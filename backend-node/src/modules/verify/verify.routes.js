import { Router } from 'express';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { uploadSinglePdf } from '../../middleware/upload.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { javaDocClient } from '../../clients/javaDocClient.js';
import { badRequest } from '../../utils/AppError.js';

const router = Router();
const verifyLimiter = rateLimit({ scope: 'public_verify', max: 12, windowSeconds: 60 });

/**
 * PUBLIC endpoint (no login required).
 * - Never saves uploaded PDF to disk.
 * - Never leaks firmId, caseId, filename, client, or uploader identity!
 * - Returns earliest upload timestamp only if exact SHA-256 exists.
 */
router.post(
  '/document-integrity',
  verifyLimiter,
  uploadSinglePdf('file'),
  asyncHandler(async (req, res) => {
    if (!req.file?.buffer) {
      throw badRequest('FILE_REQUIRED', 'Please upload a PDF file to verify.');
    }

    const validation = await javaDocClient.validateAndHash(req.file.buffer, {
      requestId: req.requestId,
      purpose: 'VERIFY',
    });

    const earliestMatch = await DocumentVersion.findOne({ sha256Hex: validation.sha256Hex })
      .sort({ uploadedAt: 1 })
      .select('uploadedAt -_id')
      .lean();

    if (!earliestMatch) {
      return res.json({
        status: 'NOT_FOUND_OR_MODIFIED',
        sha256Hex: validation.sha256Hex,
        pageCount: validation.pageCount,
        message: 'No exact byte-for-byte match was found in CaseVault records. The file may have been modified or never uploaded here.',
        disclaimer: 'SHA-256 verifies byte-level file integrity only — it is not a legal digital signature.',
      });
    }

    return res.json({
      status: 'INTEGRITY_VERIFIED',
      sha256Hex: validation.sha256Hex,
      pageCount: validation.pageCount,
      earliestUploadedAt: earliestMatch.uploadedAt,
      message: 'Exact byte-for-byte SHA-256 match found in CaseVault upload records.',
      disclaimer: 'SHA-256 confirms no post-upload changes to these bytes. It is NOT a statutory digital signature or proof of legal authenticity.',
    });
  }),
);

export default router;
