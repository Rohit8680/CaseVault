import { Router } from 'express';
import { z } from 'zod';
import { ROLE_VALUES, ROLES } from '../../config/constants.js';
import { Firm, User, Invite, Case, RefreshToken } from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { assertFirmAdmin, assertTeamDirectoryAccess } from '../../policies/firm.policy.js';
import { badRequest, notFound } from '../../utils/AppError.js';
import { randomOpaqueToken, sha256Hex } from '../../utils/crypto.js';
import { isValidTimezone } from '../../utils/time.js';
import { recordAudit } from '../../utils/audit.js';
import { withTransaction } from '../../utils/transactions.js';
import { sendEmail } from '../../clients/mailerClient.js';
import { env } from '../../config/env.js';

const router = Router();
router.use(authenticate);

const updateSettingsSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  defaultTimezone: z.string().refine(isValidTimezone, 'Invalid IANA timezone').optional(),
  hearingDefaultDurationMinutes: z.number().int().min(15).max(480).optional(),
  branding: z
    .object({
      address: z.string().trim().max(240).optional(),
      phone: z.string().trim().max(40).optional(),
      email: z.string().trim().email().optional(),
      receiptPrefix: z.string().trim().min(1).max(8).optional(),
    })
    .optional(),
});

const createInviteSchema = z.object({
  email: z.string().trim().email().max(160).transform((s) => s.toLowerCase()),
  role: z.enum(ROLE_VALUES),
  caseIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).max(20).optional().default([]),
});

router.get(
  '/settings',
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const firm = await Firm.findById(req.user.firmId).lean();
    res.json({ firm });
  }),
);

router.patch(
  '/settings',
  validate({ body: updateSettingsSchema }),
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const updates = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.defaultTimezone !== undefined) updates.defaultTimezone = req.body.defaultTimezone;
    if (req.body.hearingDefaultDurationMinutes !== undefined) {
      updates.hearingDefaultDurationMinutes = req.body.hearingDefaultDurationMinutes;
    }
    if (req.body.branding) {
      for (const [k, v] of Object.entries(req.body.branding)) {
        if (v !== undefined) updates[`branding.${k}`] = v;
      }
    }
    const firm = await Firm.findByIdAndUpdate(req.user.firmId, { $set: updates }, { new: true }).lean();
    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'FIRM_SETTINGS_UPDATED',
      targetType: 'Firm',
      targetId: req.user.firmId,
      req,
      metadata: { updatedKeys: Object.keys(updates) },
    });
    res.json({ firm });
  }),
);

router.get(
  '/team',
  asyncHandler(async (req, res) => {
    assertTeamDirectoryAccess(req.user);
    const members = await User.find({ firmId: req.user.firmId, status: { $ne: 'PENDING_APPROVAL' } })
      .select('_id name email role status barCouncilId lastLoginAt createdAt')
      .sort({ role: 1, name: 1 })
      .lean();
    const pendingClients =
      req.user.role === ROLES.FIRM_ADMIN
        ? await User.find({ firmId: req.user.firmId, role: ROLES.CLIENT, status: 'PENDING_APPROVAL' })
            .select('_id name email phone signupNote createdAt')
            .sort({ createdAt: -1 })
            .lean()
        : [];
    const invites =
      req.user.role === ROLES.FIRM_ADMIN
        ? await Invite.find({
            firmId: req.user.firmId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { $gt: new Date() },
          })
            .select('_id email role caseIds expiresAt createdAt')
            .lean()
        : [];
    res.json({ members, pendingClients, invites });
  }),
);

router.post(
  '/invites',
  validate({ body: createInviteSchema }),
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const { email, role, caseIds } = req.body;

    if (caseIds.length > 0) {
      const validCases = await Case.countDocuments({
        _id: { $in: caseIds },
        firmId: req.user.firmId,
      });
      if (validCases !== caseIds.length) {
        throw badRequest('INVALID_CASES', 'One or more caseIds do not belong to your firm.');
      }
    }

    const rawToken = randomOpaqueToken(24);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invite = await Invite.create({
      firmId: req.user.firmId,
      email,
      role,
      caseIds,
      tokenHash,
      invitedBy: req.user.id,
      expiresAt,
    });

    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'INVITE_CREATED',
      targetType: 'Invite',
      targetId: invite._id,
      req,
      metadata: { email, role, caseCount: caseIds.length },
    });

    const inviteUrl = `${env.ALLOWED_ORIGINS[0]}/accept-invite?token=${rawToken}`;
    await sendEmail({
      to: email,
      subject: `You are invited to ${req.firm.name} on CaseVault`,
      text: `Join ${req.firm.name} as ${role}: ${inviteUrl} (expires in 7 days).`,
    });

    res.status(201).json({
      invite: {
        id: String(invite._id),
        email,
        role,
        caseIds,
        expiresAt,
      },
      // Returned in non-production so local testing doesn't require SMTP
      ...(env.NODE_ENV !== 'production' ? { devInviteToken: rawToken, devInviteUrl: inviteUrl } : {}),
    });
  }),
);

router.delete(
  '/invites/:inviteId',
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const updated = await Invite.findOneAndUpdate(
      { _id: req.params.inviteId, firmId: req.user.firmId, acceptedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    ).lean();
    if (!updated) throw notFound('Active invite not found.');
    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'INVITE_REVOKED',
      targetType: 'Invite',
      targetId: updated._id,
      req,
    });
    res.json({ ok: true });
  }),
);

router.patch(
  '/team/:userId/role',
  validate({ body: z.object({ role: z.enum(ROLE_VALUES) }) }),
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const target = await User.findOne({ _id: req.params.userId, firmId: req.user.firmId });
    if (!target) throw notFound('Team member not found.');

    if (target.role === ROLES.FIRM_ADMIN && req.body.role !== ROLES.FIRM_ADMIN) {
      const adminCount = await User.countDocuments({
        firmId: req.user.firmId,
        role: ROLES.FIRM_ADMIN,
        status: 'ACTIVE',
      });
      if (adminCount <= 1) {
        throw badRequest('LAST_ADMIN', 'Cannot demote the last active Firm Admin.');
      }
    }

    const oldRole = target.role;
    target.role = req.body.role;
    target.tokenVersion += 1; // Force re-auth with updated role
    await target.save();

    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'USER_ROLE_CHANGED',
      targetType: 'User',
      targetId: target._id,
      req,
      metadata: { oldRole, newRole: req.body.role },
    });
    res.json({ user: { id: String(target._id), role: target.role } });
  }),
);

router.patch(
  '/team/:userId/status',
  validate({ body: z.object({ status: z.enum(['ACTIVE', 'DISABLED']) }) }),
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const target = await User.findOne({ _id: req.params.userId, firmId: req.user.firmId });
    if (!target) throw notFound('Team member not found.');
    if (String(target._id) === req.user.id && req.body.status === 'DISABLED') {
      throw badRequest('SELF_DISABLE', 'You cannot disable your own account.');
    }

    target.status = req.body.status;
    target.tokenVersion += 1;
    await target.save();

    if (req.body.status === 'DISABLED') {
      await RefreshToken.updateMany(
        { firmId: req.user.firmId, userId: target._id, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
    }

    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'USER_STATUS_CHANGED',
      targetType: 'User',
      targetId: target._id,
      req,
      metadata: { status: req.body.status },
    });
    res.json({ user: { id: String(target._id), status: target.status } });
  }),
);

router.post(
  '/pending-clients/:userId/approve',
  validate({
    body: z.object({
      caseIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).max(20).optional().default([]),
    }),
  }),
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const { caseIds } = req.body;
    if (caseIds.length > 0) {
      const validCount = await Case.countDocuments({ _id: { $in: caseIds }, firmId: req.user.firmId });
      if (validCount !== caseIds.length) {
        throw badRequest('INVALID_CASES', 'One or more cases do not belong to your firm.');
      }
    }

    const approved = await withTransaction(async (session) => {
      const client = await User.findOneAndUpdate(
        {
          _id: req.params.userId,
          firmId: req.user.firmId,
          role: ROLES.CLIENT,
          status: 'PENDING_APPROVAL',
        },
        { $set: { status: 'ACTIVE' } },
        { new: true, session },
      );
      if (!client) throw notFound('Pending client request not found.');

      if (caseIds.length > 0) {
        await Case.updateMany(
          { _id: { $in: caseIds }, firmId: req.user.firmId },
          { $addToSet: { clientIds: client._id } },
          { session },
        );
      }

      await recordAudit(
        {
          firmId: req.user.firmId,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'CLIENT_APPROVED',
          targetType: 'User',
          targetId: client._id,
          req,
          metadata: { email: client.email, assignedCases: caseIds.length },
        },
        { session },
      );
      return client;
    });

    res.json({ user: { id: String(approved._id), status: approved.status } });
  }),
);

router.post(
  '/pending-clients/:userId/reject',
  asyncHandler(async (req, res) => {
    assertFirmAdmin(req.user);
    const rejected = await User.findOneAndUpdate(
      {
        _id: req.params.userId,
        firmId: req.user.firmId,
        role: ROLES.CLIENT,
        status: 'PENDING_APPROVAL',
      },
      { $set: { status: 'DISABLED' } },
      { new: true },
    ).lean();
    if (!rejected) throw notFound('Pending client request not found.');

    await recordAudit({
      firmId: req.user.firmId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'CLIENT_REJECTED',
      targetType: 'User',
      targetId: rejected._id,
      req,
      metadata: { email: rejected.email },
    });
    res.json({ ok: true });
  }),
);

export default router;
