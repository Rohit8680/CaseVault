import { Router } from 'express';
import { z } from 'zod';
import { HEARING_STATUS } from '../../config/constants.js';
import { Case, Hearing, User } from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { caseScopeFilter } from '../../policies/case.policy.js';
import {
  assertCanExportCauseList,
  assertCanWriteHearing,
  projectHearingForRole,
} from '../../policies/hearing.policy.js';
import { badRequest, notFound } from '../../utils/AppError.js';
import {
  formatTimeRangeInTimezone,
  getUtcDayBoundsForTimezone,
  isValidTimezone,
} from '../../utils/time.js';
import { withTransaction } from '../../utils/transactions.js';
import { recordAudit } from '../../utils/audit.js';
import { javaDocClient } from '../../clients/javaDocClient.js';

const router = Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/);

const clashCheckSchema = z.object({
  advocateId: objectId,
  scheduledStartAt: z.string().datetime(),
  durationMinutes: z.number().int().min(15).max(480),
  excludeHearingId: objectId.optional(),
});

const createHearingSchema = z.object({
  advocateId: objectId.optional(),
  scheduledStartAt: z.string().datetime(),
  durationMinutes: z.number().int().min(15).max(480).optional(),
  timezone: z.string().refine(isValidTimezone, 'Invalid timezone').optional(),
  courtName: z.string().trim().min(2).max(160).optional(),
  courtroom: z.string().trim().max(60).optional().default(''),
  purpose: z.string().trim().min(2).max(300),
  outcomeSummary: z.string().trim().max(2000).optional().default(''),
  internalNotes: z.string().trim().max(2000).optional().default(''),
  clashOverrideReason: z.string().trim().max(500).optional().default(''),
});

const updateHearingSchema = z.object({
  scheduledStartAt: z.string().datetime().optional(),
  durationMinutes: z.number().int().min(15).max(480).optional(),
  courtName: z.string().trim().min(2).max(160).optional(),
  courtroom: z.string().trim().max(60).optional(),
  purpose: z.string().trim().min(2).max(300).optional(),
  status: z.enum(HEARING_STATUS).optional(),
  outcomeSummary: z.string().trim().max(2000).optional(),
  internalNotes: z.string().trim().max(2000).optional(),
});

async function detectClashes({ firmId, advocateId, startUtc, endUtc, excludeHearingId = null }) {
  const query = {
    firmId,
    advocateId,
    status: 'SCHEDULED',
    scheduledStartAt: { $lt: endUtc },
    scheduledEndAt: { $gt: startUtc },
  };
  if (excludeHearingId) query._id = { $ne: excludeHearingId };
  return Hearing.find(query)
    .populate('caseId', 'caseNumber title courtName')
    .select('_id caseId courtName courtroom scheduledStartAt scheduledEndAt timezone')
    .lean();
}

async function syncCaseNextHearing(firmId, caseId, session) {
  const next = await Hearing.findOne({
    firmId,
    caseId,
    status: 'SCHEDULED',
    scheduledStartAt: { $gte: new Date() },
  })
    .sort({ scheduledStartAt: 1 })
    .select('scheduledStartAt')
    .session(session)
    .lean();
  await Case.updateOne(
    { _id: caseId, firmId },
    { $set: { nextHearingAt: next?.scheduledStartAt || null } },
    { session },
  );
}

router.post(
  '/clash-check',
  validate({ body: clashCheckSchema }),
  asyncHandler(async (req, res) => {
    assertCanExportCauseList(req.user);
    const startUtc = new Date(req.body.scheduledStartAt);
    const endUtc = new Date(startUtc.getTime() + req.body.durationMinutes * 60_000);
    const clashes = await detectClashes({
      firmId: req.user.firmId,
      advocateId: req.body.advocateId,
      startUtc,
      endUtc,
      excludeHearingId: req.body.excludeHearingId,
    });
    res.json({ hasClash: clashes.length > 0, clashes });
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const accessibleCases = await Case.find(caseScopeFilter(req.user)).select('_id').lean();
    const caseIds = accessibleCases.map((c) => c._id);

    const filter = { firmId: req.user.firmId, caseId: { $in: caseIds } };
    if (req.query.caseId) {
      if (!caseIds.some((id) => String(id) === String(req.query.caseId))) {
        return res.json({ hearings: [] });
      }
      filter.caseId = req.query.caseId;
    }
    if (req.query.from || req.query.to) {
      filter.scheduledStartAt = {};
      if (req.query.from) filter.scheduledStartAt.$gte = new Date(req.query.from);
      if (req.query.to) filter.scheduledStartAt.$lte = new Date(req.query.to);
    }

    const hearings = await Hearing.find(filter)
      .populate('caseId', 'caseNumber title stage courtName')
      .populate('advocateId', 'name email')
      .sort({ scheduledStartAt: 1 })
      .limit(200)
      .lean();

    res.json({ hearings: hearings.map((h) => projectHearingForRole(h, req.user.role)) });
  }),
);

async function loadCauseListData(req, dateStr, tz) {
  const { startUtc, endUtc } = getUtcDayBoundsForTimezone(dateStr, tz);
  const accessibleCases = await Case.find(caseScopeFilter(req.user)).select('_id').lean();
  const hearings = await Hearing.find({
    firmId: req.user.firmId,
    caseId: { $in: accessibleCases.map((c) => c._id) },
    status: { $ne: 'CANCELLED' },
    scheduledStartAt: { $gte: startUtc, $lt: endUtc },
  })
    .populate('caseId', 'caseNumber title')
    .populate('advocateId', 'name')
    .sort({ scheduledStartAt: 1 })
    .lean();

  return hearings.map((h) => ({
    id: String(h._id),
    scheduledStartAt: h.scheduledStartAt,
    scheduledEndAt: h.scheduledEndAt,
    timeLabel: formatTimeRangeInTimezone(h.scheduledStartAt, h.scheduledEndAt, tz),
    caseNumber: h.caseId?.caseNumber || '-',
    title: h.caseId?.title || '-',
    courtName: h.courtName,
    courtroom: h.courtroom || '',
    advocateName: h.advocateId?.name || '-',
    purpose: h.purpose,
    hasClash: Boolean(h.clashWarning?.hasClash),
    status: h.status,
  }));
}

router.get(
  '/cause-list',
  validate({
    query: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
      timezone: z.string().refine(isValidTimezone, 'Invalid timezone').optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    assertCanExportCauseList(req.user);
    const tz = req.query.timezone || req.firm.defaultTimezone || 'Asia/Kolkata';
    const entries = await loadCauseListData(req, req.query.date, tz);
    res.json({ date: req.query.date, timezone: tz, hearings: entries });
  }),
);

router.get(
  '/cause-list/pdf',
  validate({
    query: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
      timezone: z.string().refine(isValidTimezone, 'Invalid timezone').optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    assertCanExportCauseList(req.user);
    const tz = req.query.timezone || req.firm.defaultTimezone || 'Asia/Kolkata';
    const entries = await loadCauseListData(req, req.query.date, tz);

    const pdf = await javaDocClient.generateCauseListPdf(
      {
        firmName: req.firm.name,
        dateLabel: req.query.date,
        timezone: tz,
        generatedAtUtc: new Date().toISOString(),
        hearings: entries.map(({ timeLabel, caseNumber, title, courtName, courtroom, advocateName, purpose, hasClash }) => ({
          timeLabel,
          caseNumber,
          title,
          courtName,
          courtroom,
          advocateName,
          purpose,
          hasClash,
        })),
      },
      { requestId: req.requestId },
    );

    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'CAUSE_LIST_EXPORTED',
      req,
      metadata: { date: req.query.date, count: entries.length, sha256Hex: pdf.sha256Hex },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="cause-list-${req.query.date}.pdf"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf.pdfBuffer);
  }),
);

export const createCaseHearingHandler = [
  validate({ body: createHearingSchema }),
  asyncHandler(async (req, res) => {
    const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
    if (!caseDoc) throw notFound('Case not found.');
    assertCanWriteHearing(req.user, caseDoc);

    const advocateId = req.body.advocateId || String(caseDoc.leadAdvocateId);
    const advocate = await User.findOne({ _id: advocateId, firmId: req.user.firmId, status: 'ACTIVE' }).lean();
    if (!advocate) throw badRequest('INVALID_ADVOCATE', 'Selected advocate does not belong to your firm.');

    const durationMinutes = req.body.durationMinutes || req.firm.hearingDefaultDurationMinutes || 60;
    const startUtc = new Date(req.body.scheduledStartAt);
    const endUtc = new Date(startUtc.getTime() + durationMinutes * 60_000);
    const tz = req.body.timezone || req.firm.defaultTimezone || 'Asia/Kolkata';

    const clashes = await detectClashes({ firmId: req.user.firmId, advocateId, startUtc, endUtc });

    const created = await withTransaction(async (session) => {
      const [hearing] = await Hearing.create(
        [
          {
            firmId: req.user.firmId,
            caseId: caseDoc._id,
            advocateId,
            scheduledStartAt: startUtc,
            scheduledEndAt: endUtc,
            durationMinutes,
            timezone: tz,
            courtName: req.body.courtName || caseDoc.courtName,
            courtroom: req.body.courtroom || caseDoc.courtroom || '',
            purpose: req.body.purpose,
            outcomeSummary: req.body.outcomeSummary,
            internalNotes: req.body.internalNotes,
            clashWarning: {
              hasClash: clashes.length > 0,
              conflictingHearingIds: clashes.map((c) => c._id),
              acknowledgedBy: clashes.length > 0 ? req.user.id : null,
              reason: req.body.clashOverrideReason || '',
            },
            createdBy: req.user.id,
          },
        ],
        { session },
      );
      await syncCaseNextHearing(req.user.firmId, caseDoc._id, session);
      await recordAudit(
        {
          firmId: req.user.firmId,
          caseId: caseDoc._id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'HEARING_CREATED',
          targetType: 'Hearing',
          targetId: hearing._id,
          req,
          metadata: { hasClash: clashes.length > 0, clashCount: clashes.length },
        },
        { session },
      );
      return hearing;
    });

    res.status(201).json({ hearing: created, clashes });
  }),
];

router.patch(
  '/:hearingId',
  validate({ body: updateHearingSchema }),
  asyncHandler(async (req, res) => {
    const existing = await Hearing.findOne({ _id: req.params.hearingId, firmId: req.user.firmId });
    if (!existing) throw notFound('Hearing not found.');
    const caseDoc = await Case.findOne({ _id: existing.caseId, firmId: req.user.firmId }).lean();
    assertCanWriteHearing(req.user, caseDoc);

    const updated = await withTransaction(async (session) => {
      Object.assign(existing, req.body);
      if (req.body.scheduledStartAt || req.body.durationMinutes) {
        const startUtc = new Date(existing.scheduledStartAt);
        existing.scheduledEndAt = new Date(startUtc.getTime() + existing.durationMinutes * 60_000);
        const clashes = await detectClashes({
          firmId: req.user.firmId,
          advocateId: existing.advocateId,
          startUtc,
          endUtc: existing.scheduledEndAt,
          excludeHearingId: existing._id,
        });
        existing.clashWarning = {
          hasClash: clashes.length > 0,
          conflictingHearingIds: clashes.map((c) => c._id),
          acknowledgedBy: clashes.length > 0 ? req.user.id : null,
          reason: existing.clashWarning?.reason || '',
        };
      }
      await existing.save({ session });
      await syncCaseNextHearing(req.user.firmId, existing.caseId, session);
      await recordAudit(
        {
          firmId: req.user.firmId,
          caseId: existing.caseId,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'HEARING_UPDATED',
          targetType: 'Hearing',
          targetId: existing._id,
          req,
          metadata: { updatedKeys: Object.keys(req.body) },
        },
        { session },
      );
      return existing;
    });

    res.json({ hearing: updated });
  }),
);

router.delete(
  '/:hearingId',
  asyncHandler(async (req, res) => {
    if (req.user.role !== 'FIRM_ADMIN') {
      throw badRequest('FORBIDDEN', 'Only Firm Admin can cancel hearings.');
    }
    const updated = await withTransaction(async (session) => {
      const h = await Hearing.findOneAndUpdate(
        { _id: req.params.hearingId, firmId: req.user.firmId },
        { $set: { status: 'CANCELLED' } },
        { new: true, session },
      );
      if (!h) throw notFound('Hearing not found.');
      await syncCaseNextHearing(req.user.firmId, h.caseId, session);
      await recordAudit(
        {
          firmId: req.user.firmId,
          caseId: h.caseId,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'HEARING_CANCELLED',
          targetType: 'Hearing',
          targetId: h._id,
          req,
        },
        { session },
      );
      return h;
    });
    res.json({ ok: true, hearing: updated });
  }),
);

export default router;
