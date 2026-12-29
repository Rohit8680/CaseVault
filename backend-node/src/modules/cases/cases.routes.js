import { Router } from 'express';
import { z } from 'zod';
import { CASE_CATEGORIES, CASE_STAGES, ROLES } from '../../config/constants.js';
import { Case, Notification, User } from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import {
  assertCanManageCase,
  assertCanViewCase,
  caseScopeFilter,
  projectCaseForRole,
} from '../../policies/case.policy.js';
import { badRequest, conflict, notFound } from '../../utils/AppError.js';
import { normalizePartyName } from '../../utils/normalize.js';
import { recordAudit } from '../../utils/audit.js';
import { withTransaction } from '../../utils/transactions.js';

const router = Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ObjectId');

const createCaseSchema = z.object({
  caseNumber: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(200),
  courtName: z.string().trim().min(2).max(160),
  courtroom: z.string().trim().max(60).optional().default(''),
  judgeName: z.string().trim().max(120).optional().default(''),
  category: z.enum(CASE_CATEGORIES),
  matterType: z.string().trim().max(120).optional().default(''),
  applicableSections: z.string().trim().max(240).optional().default(''),
  oppositeParty: z.string().trim().min(2).max(200),
  filedAt: z.string().datetime().optional(),
  description: z.string().trim().max(2000).optional().default(''),
  assignedJuniorIds: z.array(objectId).max(20).optional().default([]),
  clientIds: z.array(objectId).max(20).optional().default([]),
  conflictOverrideReason: z.string().trim().max(500).optional().default(''),
});

const updateCaseSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  courtName: z.string().trim().min(2).max(160).optional(),
  courtroom: z.string().trim().max(60).optional(),
  judgeName: z.string().trim().max(120).optional(),
  category: z.enum(CASE_CATEGORIES).optional(),
  matterType: z.string().trim().max(120).optional(),
  applicableSections: z.string().trim().max(240).optional(),
  description: z.string().trim().max(2000).optional(),
});

async function findConflicts(firmId, oppositeParty, excludeCaseId = null) {
  const normalized = normalizePartyName(oppositeParty);
  if (!normalized || normalized.length < 2) return { normalized, matches: [] };
  const query = { firmId, oppositePartyNormalized: normalized, isArchived: false };
  if (excludeCaseId) query._id = { $ne: excludeCaseId };
  const matches = await Case.find(query)
    .select('_id caseNumber title oppositeParty stage courtName')
    .limit(10)
    .lean();
  return { normalized, matches };
}

router.post(
  '/conflict-check',
  validate({ body: z.object({ oppositeParty: z.string().trim().min(2).max(200) }) }),
  asyncHandler(async (req, res) => {
    assertCanManageCase(req.user);
    const { normalized, matches } = await findConflicts(req.user.firmId, req.body.oppositeParty);
    res.json({
      hasConflict: matches.length > 0,
      normalizedQuery: normalized,
      matches,
    });
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = { ...caseScopeFilter(req.user), isArchived: req.query.includeArchived === 'true' ? { $in: [true, false] } : false };
    if (req.query.stage && CASE_STAGES.includes(req.query.stage)) {
      filter.stage = req.query.stage;
    }
    if (req.query.q) {
      const q = String(req.query.q).trim().slice(0, 80);
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { caseNumber: regex },
        { title: regex },
        { matterType: regex },
        { applicableSections: regex },
        { oppositeParty: regex },
        { courtName: regex },
      ];
    }

    const cases = await Case.find(filter)
      .populate('leadAdvocateId', 'name email')
      .populate('assignedJuniorIds', 'name email')
      .populate('clientIds', 'name email')
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();

    res.json({ cases: cases.map((c) => projectCaseForRole(c, req.user.role)) });
  }),
);

router.post(
  '/',
  validate({ body: createCaseSchema }),
  asyncHandler(async (req, res) => {
    assertCanManageCase(req.user);
    const data = req.body;

    // Validate all assigned members belong strictly to the same firm
    const allIds = [...new Set([...data.assignedJuniorIds, ...data.clientIds])];
    if (allIds.length > 0) {
      const count = await User.countDocuments({
        _id: { $in: allIds },
        firmId: req.user.firmId,
        status: 'ACTIVE',
      });
      if (count !== allIds.length) {
        throw badRequest('INVALID_MEMBERS', 'All assigned users must be active members of your firm.');
      }
    }

    const { normalized, matches } = await findConflicts(req.user.firmId, data.oppositeParty);
    if (matches.length > 0 && !data.conflictOverrideReason) {
      throw conflict(
        'Potential conflict of interest detected with an existing opposite party in your firm.',
        'CONFLICT_OF_INTEREST',
        { matches },
      );
    }

    const now = new Date();
    const created = await withTransaction(async (session) => {
      const [caseDoc] = await Case.create(
        [
          {
            firmId: req.user.firmId,
            caseNumber: data.caseNumber,
            title: data.title,
            courtName: data.courtName,
            courtroom: data.courtroom,
            judgeName: data.judgeName,
            category: data.category,
            matterType: data.matterType,
            applicableSections: data.applicableSections,
            oppositeParty: data.oppositeParty,
            oppositePartyNormalized: normalized || data.oppositeParty.toLowerCase(),
            conflictAcknowledged:
              matches.length > 0
                ? {
                    status: 'WARNED_OVERRIDDEN',
                    matchedCaseIds: matches.map((m) => m._id),
                    reason: data.conflictOverrideReason,
                    acknowledgedBy: req.user.id,
                    acknowledgedAt: now,
                  }
                : { status: 'NONE', matchedCaseIds: [] },
            stage: 'FILED',
            stageHistory: [{ stage: 'FILED', changedBy: req.user.id, changedAt: now, note: 'Case opened' }],
            leadAdvocateId: req.user.id,
            assignedJuniorIds: data.assignedJuniorIds,
            clientIds: data.clientIds,
            filedAt: data.filedAt ? new Date(data.filedAt) : now,
            description: data.description,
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
          action: matches.length > 0 ? 'CASE_CONFLICT_OVERRIDDEN' : 'CASE_CREATED',
          targetType: 'Case',
          targetId: caseDoc._id,
          req,
          metadata: { caseNumber: data.caseNumber, conflictCount: matches.length },
        },
        { session },
      );
      return caseDoc;
    });

    res.status(201).json({ case: created });
  }),
);

router.get(
  '/:caseId',
  asyncHandler(async (req, res) => {
    const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId })
      .populate('leadAdvocateId', 'name email role')
      .populate('assignedJuniorIds', 'name email role')
      .populate('clientIds', 'name email role')
      .populate('stageHistory.changedBy', 'name role')
      .lean();
    if (!caseDoc) throw notFound('Case not found.');
    assertCanViewCase(req.user, caseDoc);
    res.json({ case: projectCaseForRole(caseDoc, req.user.role) });
  }),
);

router.patch(
  '/:caseId',
  validate({ body: updateCaseSchema }),
  asyncHandler(async (req, res) => {
    assertCanManageCase(req.user);
    const updated = await Case.findOneAndUpdate(
      { _id: req.params.caseId, firmId: req.user.firmId },
      { $set: req.body },
      { new: true },
    ).lean();
    if (!updated) throw notFound('Case not found.');
    await recordAudit({
      firmId: req.user.firmId,
      caseId: updated._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'CASE_UPDATED',
      targetType: 'Case',
      targetId: updated._id,
      req,
      metadata: { updatedKeys: Object.keys(req.body) },
    });
    res.json({ case: updated });
  }),
);

router.patch(
  '/:caseId/stage',
  validate({
    body: z.object({
      stage: z.enum(CASE_STAGES),
      note: z.string().trim().max(500).optional().default(''),
    }),
  }),
  asyncHandler(async (req, res) => {
    assertCanManageCase(req.user);
    const { stage, note } = req.body;
    const now = new Date();

    const updated = await withTransaction(async (session) => {
      const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).session(session);
      if (!caseDoc) throw notFound('Case not found.');
      const previousStage = caseDoc.stage;
      caseDoc.stage = stage;
      caseDoc.stageHistory.push({ stage, changedBy: req.user.id, changedAt: now, note });
      await caseDoc.save({ session });

      const recipientIds = [...new Set([...caseDoc.clientIds, ...caseDoc.assignedJuniorIds].map(String))];
      if (recipientIds.length > 0) {
        await Notification.insertMany(
          recipientIds.map((uid) => ({
            firmId: req.user.firmId,
            userId: uid,
            type: 'STAGE_UPDATED',
            title: `Case stage updated: ${caseDoc.caseNumber}`,
            message: `${caseDoc.title} moved from ${previousStage} to ${stage}.${note ? ` (${note})` : ''}`,
            caseId: caseDoc._id,
          })),
          { session },
        );
      }

      await recordAudit(
        {
          firmId: req.user.firmId,
          caseId: caseDoc._id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'CASE_STAGE_UPDATED',
          targetType: 'Case',
          targetId: caseDoc._id,
          req,
          metadata: { previousStage, stage, note },
        },
        { session },
      );
      return caseDoc;
    });

    res.json({ case: updated });
  }),
);

router.patch(
  '/:caseId/members',
  validate({
    body: z.object({
      assignedJuniorIds: z.array(objectId).max(20).optional(),
      clientIds: z.array(objectId).max(20).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    assertCanManageCase(req.user);
    const updates = {};
    if (req.body.assignedJuniorIds) {
      const cnt = await User.countDocuments({
        _id: { $in: req.body.assignedJuniorIds },
        firmId: req.user.firmId,
        role: { $in: [ROLES.JUNIOR_ADVOCATE, ROLES.FIRM_ADMIN] },
        status: 'ACTIVE',
      });
      if (cnt !== req.body.assignedJuniorIds.length) {
        throw badRequest('INVALID_JUNIORS', 'All assigned advocates must be active firm members.');
      }
      updates.assignedJuniorIds = req.body.assignedJuniorIds;
    }
    if (req.body.clientIds) {
      const cnt = await User.countDocuments({
        _id: { $in: req.body.clientIds },
        firmId: req.user.firmId,
        role: ROLES.CLIENT,
        status: 'ACTIVE',
      });
      if (cnt !== req.body.clientIds.length) {
        throw badRequest('INVALID_CLIENTS', 'All clients must be active CLIENT users in your firm.');
      }
      updates.clientIds = req.body.clientIds;
    }

    const updated = await Case.findOneAndUpdate(
      { _id: req.params.caseId, firmId: req.user.firmId },
      { $set: updates },
      { new: true },
    )
      .populate('assignedJuniorIds', 'name email')
      .populate('clientIds', 'name email')
      .lean();
    if (!updated) throw notFound('Case not found.');

    await recordAudit({
      firmId: req.user.firmId,
      caseId: updated._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'CASE_MEMBERS_UPDATED',
      targetType: 'Case',
      targetId: updated._id,
      req,
      metadata: { updatedKeys: Object.keys(updates) },
    });
    res.json({ case: updated });
  }),
);

router.delete(
  '/:caseId',
  asyncHandler(async (req, res) => {
    assertCanManageCase(req.user);
    const archived = await Case.findOneAndUpdate(
      { _id: req.params.caseId, firmId: req.user.firmId },
      { $set: { isArchived: true } },
      { new: true },
    ).lean();
    if (!archived) throw notFound('Case not found.');
    await recordAudit({
      firmId: req.user.firmId,
      caseId: archived._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'CASE_ARCHIVED',
      targetType: 'Case',
      targetId: archived._id,
      req,
    });
    res.json({ ok: true, case: archived });
  }),
);

export default router;
