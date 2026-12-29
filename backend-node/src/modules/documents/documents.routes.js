import { Router } from 'express';
import { z } from 'zod';
import { DOC_TYPES, DOWNLOAD_TOKEN_TTL_SECONDS, ROLES } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { getRedisStore } from '../../config/redis.js';
import { Case, Document, DocumentVersion, Notification } from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { uploadSinglePdf } from '../../middleware/upload.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { assertCanViewCase } from '../../policies/case.policy.js';
import {
  assertCanBuildBriefPack,
  assertCanChangeVisibility,
  assertCanDownloadVersion,
  assertCanUploadDocument,
} from '../../policies/document.policy.js';
import { javaDocClient } from '../../clients/javaDocClient.js';
import { generateRandomPdfKey, storage } from '../../storage/storageAdapter.js';
import { badRequest, notFound, unauthorized } from '../../utils/AppError.js';
import { randomOpaqueToken, sanitizeDisplayFilename, sha256Hex } from '../../utils/crypto.js';
import { withTransaction } from '../../utils/transactions.js';
import { recordAudit } from '../../utils/audit.js';

const router = Router();
const downloadLimiter = rateLimit({ scope: 'download', max: 40, windowSeconds: 60 });

// Token-bound download route (does NOT require Bearer header — verified by single-use Redis token!)
router.get(
  '/download/:token',
  downloadLimiter,
  asyncHandler(async (req, res) => {
    const rawToken = String(req.params.token || '');
    if (rawToken.length < 20) throw unauthorized('Invalid download token.');

    const redisKey = `dl:${sha256Hex(rawToken)}`;
    const rawPayload = await getRedisStore().getDel(redisKey); // Atomic single-use consume!
    if (!rawPayload) {
      throw unauthorized('Download token is invalid, expired, or already used.', 'DOWNLOAD_TOKEN_INVALID');
    }

    const meta = JSON.parse(rawPayload);
    await recordAudit({
      firmId: meta.firmId,
      caseId: meta.caseId,
      actorId: meta.userId,
      actorRole: meta.role,
      action: 'DOC_DOWNLOADED',
      targetType: 'DocumentVersion',
      targetId: meta.versionId,
      req,
      metadata: { versionNumber: meta.versionNumber },
    });

    const buffer = await storage.getBuffer(meta.storageKey);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDisplayFilename(meta.originalFileName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(buffer);
  }),
);

// All other document endpoints require JWT authentication
router.use(authenticate);

export const listCaseDocumentsHandler = asyncHandler(async (req, res) => {
  const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
  if (!caseDoc) throw notFound('Case not found.');
  assertCanViewCase(req.user, caseDoc);

  const docs = await Document.find({
    firmId: req.user.firmId,
    caseId: caseDoc._id,
    isArchived: false,
  })
    .sort({ createdAt: -1 })
    .lean();

  const versionFilter = { firmId: req.user.firmId, caseId: caseDoc._id };
  if (req.user.role === ROLES.CLIENT) {
    // STRICT version-level isolation: clients never even see draft version metadata!
    versionFilter.isClientVisible = true;
  }

  const versions = await DocumentVersion.find(versionFilter)
    .populate('uploadedBy', 'name role')
    .sort({ versionNumber: -1 })
    .lean();

  const versionsByDoc = new Map();
  for (const v of versions) {
    const key = String(v.documentId);
    if (!versionsByDoc.has(key)) versionsByDoc.set(key, []);
    versionsByDoc.get(key).push({
      _id: v._id,
      versionNumber: v.versionNumber,
      originalFileName: v.originalFileName,
      sizeBytes: v.sizeBytes,
      pageCount: v.pageCount,
      sha256Hex: v.sha256Hex,
      isClientVisible: v.isClientVisible,
      uploadNote: v.uploadNote,
      uploadedBy: v.uploadedBy,
      uploadedAt: v.uploadedAt,
    });
  }

  const result = docs
    .map((d) => ({
      _id: d._id,
      title: d.title,
      docType: d.docType,
      latestVersionNumber: req.user.role === ROLES.CLIENT ? undefined : d.latestVersionNumber,
      createdAt: d.createdAt,
      versions: versionsByDoc.get(String(d._id)) || [],
    }))
    // Hide logical document container from client if zero client-visible versions exist
    .filter((d) => req.user.role !== ROLES.CLIENT || d.versions.length > 0);

  res.json({ documents: result });
});

async function storeAndPersistVersion({ req, caseDoc, docContainer, isNewContainer, uploadNote }) {
  if (!req.file?.buffer) {
    throw badRequest('FILE_REQUIRED', 'Please attach a PDF file under the "file" field.');
  }

  // Step 1: Validate %PDF- signature, encryption, corruption, page count & compute SHA-256 in Core Java
  const validation = await javaDocClient.validateAndHash(req.file.buffer, {
    requestId: req.requestId,
    purpose: 'UPLOAD',
  });

  // Step 2: Store raw PDF under random UUID object key (no original filename on disk!)
  const storageKey = generateRandomPdfKey(`firm_${req.user.firmId}`);
  const stored = await storage.put(storageKey, req.file.buffer);
  const safeName = sanitizeDisplayFilename(req.file.originalname);

  // Step 3: Commit DB records inside MongoDB transaction; clean up orphan blob on failure
  try {
    return await withTransaction(async (session) => {
      let targetDoc;
      let nextVersionNum;

      if (isNewContainer) {
        const [created] = await Document.create(
          [
            {
              firmId: req.user.firmId,
              caseId: caseDoc._id,
              title: docContainer.title,
              docType: docContainer.docType,
              latestVersionNumber: 1,
              createdBy: req.user.id,
            },
          ],
          { session },
        );
        targetDoc = created;
        nextVersionNum = 1;
      } else {
        targetDoc = await Document.findOneAndUpdate(
          { _id: docContainer._id, firmId: req.user.firmId, caseId: caseDoc._id },
          { $inc: { latestVersionNumber: 1 } },
          { new: true, session },
        );
        if (!targetDoc) throw notFound('Document container not found.');
        nextVersionNum = targetDoc.latestVersionNumber;
      }

      const [version] = await DocumentVersion.create(
        [
          {
            firmId: req.user.firmId,
            caseId: caseDoc._id,
            documentId: targetDoc._id,
            versionNumber: nextVersionNum,
            originalFileName: safeName,
            storageKey: stored.storageKey,
            storageProvider: stored.provider,
            mimeType: 'application/pdf',
            sizeBytes: validation.sizeBytes,
            pageCount: validation.pageCount,
            sha256Hex: validation.sha256Hex,
            // FAIL-CLOSED: always hidden from client until Firm Admin explicitly shares this version!
            isClientVisible: false,
            uploadNote: uploadNote || '',
            uploadedBy: req.user.id,
            uploadedAt: new Date(),
          },
        ],
        { session },
      );

      await recordAudit(
        {
          firmId: req.user.firmId,
          caseId: caseDoc._id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'DOC_VERSION_UPLOADED',
          targetType: 'DocumentVersion',
          targetId: version._id,
          req,
          metadata: {
            documentId: String(targetDoc._id),
            versionNumber: nextVersionNum,
            sha256Hex: version.sha256Hex,
            pageCount: version.pageCount,
          },
        },
        { session },
      );

      return { document: targetDoc, version };
    });
  } catch (err) {
    await storage.deleteIfExists(stored.storageKey).catch(() => {});
    throw err;
  }
}

export const createCaseDocumentHandler = [
  uploadSinglePdf('file'),
  validate({
    body: z.object({
      title: z.string().trim().min(2).max(200),
      docType: z.enum(DOC_TYPES),
      uploadNote: z.string().trim().max(500).optional().default(''),
    }),
  }),
  asyncHandler(async (req, res) => {
    const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
    if (!caseDoc) throw notFound('Case not found.');
    assertCanUploadDocument(req.user, caseDoc);

    const { document, version } = await storeAndPersistVersion({
      req,
      caseDoc,
      docContainer: { title: req.body.title, docType: req.body.docType },
      isNewContainer: true,
      uploadNote: req.body.uploadNote,
    });
    res.status(201).json({ document, version });
  }),
];

router.post(
  '/:documentId/versions',
  uploadSinglePdf('file'),
  validate({
    body: z.object({
      uploadNote: z.string().trim().max(500).optional().default(''),
    }),
  }),
  asyncHandler(async (req, res) => {
    const docContainer = await Document.findOne({
      _id: req.params.documentId,
      firmId: req.user.firmId,
      isArchived: false,
    }).lean();
    if (!docContainer) throw notFound('Document not found.');

    const caseDoc = await Case.findOne({ _id: docContainer.caseId, firmId: req.user.firmId }).lean();
    assertCanUploadDocument(req.user, caseDoc);

    const { document, version } = await storeAndPersistVersion({
      req,
      caseDoc,
      docContainer,
      isNewContainer: false,
      uploadNote: req.body.uploadNote,
    });
    res.status(201).json({ document, version });
  }),
);

router.patch(
  '/:documentId/versions/:versionId/visibility',
  validate({ body: z.object({ isClientVisible: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    assertCanChangeVisibility(req.user);
    const version = await DocumentVersion.findOne({
      _id: req.params.versionId,
      documentId: req.params.documentId,
      firmId: req.user.firmId,
    });
    if (!version) throw notFound('Document version not found.');

    const previous = version.isClientVisible;
    version.isClientVisible = req.body.isClientVisible;
    version.visibilityChangedBy = req.user.id;
    version.visibilityChangedAt = new Date();
    await version.save();

    if (!previous && req.body.isClientVisible) {
      const caseDoc = await Case.findOne({ _id: version.caseId, firmId: req.user.firmId }).select('caseNumber clientIds').lean();
      if (caseDoc?.clientIds?.length) {
        await Notification.insertMany(
          caseDoc.clientIds.map((uid) => ({
            firmId: req.user.firmId,
            userId: uid,
            type: 'DOC_SHARED',
            title: `Document shared: ${caseDoc.caseNumber}`,
            message: `${version.originalFileName} (v${version.versionNumber}) is now available for download.`,
            caseId: caseDoc._id,
          })),
        );
      }
    }

    await recordAudit({
      firmId: req.user.firmId,
      caseId: version.caseId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'DOC_VISIBILITY_CHANGED',
      targetType: 'DocumentVersion',
      targetId: version._id,
      req,
      metadata: {
        versionNumber: version.versionNumber,
        from: previous,
        to: req.body.isClientVisible,
      },
    });

    res.json({ version });
  }),
);

router.post(
  '/:documentId/versions/:versionId/download-token',
  asyncHandler(async (req, res) => {
    const version = await DocumentVersion.findOne({
      _id: req.params.versionId,
      documentId: req.params.documentId,
      firmId: req.user.firmId,
    }).lean();
    if (!version) throw notFound('Document version not found.');

    const caseDoc = await Case.findOne({ _id: version.caseId, firmId: req.user.firmId }).lean();
    assertCanDownloadVersion(req.user, caseDoc, version);

    const rawToken = randomOpaqueToken(24);
    const redisKey = `dl:${sha256Hex(rawToken)}`;
    await getRedisStore().setEx(
      redisKey,
      DOWNLOAD_TOKEN_TTL_SECONDS,
      JSON.stringify({
        firmId: req.user.firmId,
        caseId: String(caseDoc._id),
        userId: req.user.id,
        role: req.user.role,
        versionId: String(version._id),
        versionNumber: version.versionNumber,
        storageKey: version.storageKey,
        originalFileName: version.originalFileName,
      }),
    );

    await recordAudit({
      firmId: req.user.firmId,
      caseId: caseDoc._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'DOC_DOWNLOAD_TOKEN_ISSUED',
      targetType: 'DocumentVersion',
      targetId: version._id,
      req,
      metadata: { versionNumber: version.versionNumber, ttlSeconds: DOWNLOAD_TOKEN_TTL_SECONDS },
    });

    res.json({
      downloadUrl: `/api/v1/documents/download/${rawToken}`,
      expiresInSeconds: DOWNLOAD_TOKEN_TTL_SECONDS,
    });
  }),
);

export const buildBriefPackHandler = [
  validate({
    body: z.object({
      versionIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).min(1).max(env.MAX_BRIEF_PACK_ITEMS),
      preparedFor: z.string().trim().max(160).optional().default('Court Submission'),
      watermarkText: z.string().trim().max(80).optional().default('CONFIDENTIAL - CASEVAULT'),
    }),
  }),
  asyncHandler(async (req, res) => {
    const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
    if (!caseDoc) throw notFound('Case not found.');
    assertCanBuildBriefPack(req.user, caseDoc);

    const { versionIds, preparedFor, watermarkText } = req.body;
    const versions = await DocumentVersion.find({
      _id: { $in: versionIds },
      firmId: req.user.firmId,
      caseId: caseDoc._id,
    })
      .populate('documentId', 'title docType')
      .lean();

    if (versions.length !== versionIds.length) {
      throw badRequest('INVALID_VERSIONS', 'All selected versions must belong to this case and firm.');
    }

    // Preserve exact user-selected order
    const byId = new Map(versions.map((v) => [String(v._id), v]));
    const ordered = versionIds.map((id) => byId.get(id));

    const pdfBuffers = await Promise.all(ordered.map((v) => storage.getBuffer(v.storageKey)));
    const manifest = {
      firmName: req.firm.name,
      caseNumber: caseDoc.caseNumber,
      caseTitle: caseDoc.title,
      courtName: caseDoc.courtName,
      preparedFor,
      generatedAtUtc: new Date().toISOString(),
      displayTimezone: req.firm.defaultTimezone || 'Asia/Kolkata',
      watermarkText,
      items: ordered.map((v, idx) => ({
        index: idx + 1,
        title: v.documentId?.title || v.originalFileName,
        docType: v.documentId?.docType || 'OTHER',
        versionLabel: `v${v.versionNumber}`,
      })),
    };

    const merged = await javaDocClient.mergeBriefPack(manifest, pdfBuffers, { requestId: req.requestId });

    await recordAudit({
      firmId: req.user.firmId,
      caseId: caseDoc._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'BRIEF_PACK_GENERATED',
      req,
      metadata: { itemCount: ordered.length, pageCount: merged.pageCount, sha256Hex: merged.sha256Hex },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="brief-pack-${caseDoc.caseNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-SHA256-Hex', merged.sha256Hex);
    res.setHeader('X-Page-Count', String(merged.pageCount));
    res.send(merged.pdfBuffer);
  }),
];

export default router;
