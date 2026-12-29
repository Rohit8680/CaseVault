import { Router } from 'express';
import { z } from 'zod';
import { AuditLog } from '../../models/AuditLog.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { assertFirmAdmin } from '../../policies/firm.policy.js';

const router = Router();
router.use(authenticate);

// Append-only: ZERO POST / PUT / PATCH / DELETE routes exposed here!
const querySchema = z.object({
  caseId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  actorId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  action: z.string().max(64).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

router.get(
  '/',
  validate({ query: querySchema }),
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const { caseId, actorId, action, from, to, page, limit } = req.query;
    const filter = { firmId: req.user.firmId };
    if (caseId) filter.caseId = caseId;
    if (actorId) filter.actorId = actorId;
    if (action) filter.action = action;
    if (from || to) {
      filter.occurredAt = {};
      if (from) filter.occurredAt.$gte = new Date(from);
      if (to) filter.occurredAt.$lte = new Date(to);
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorId', 'name email role')
        .sort({ occurredAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({ logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

export default router;
