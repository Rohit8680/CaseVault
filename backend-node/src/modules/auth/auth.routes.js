import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { ROLES } from '../../config/constants.js';
import { Firm, User, RefreshToken, Invite, Case, Notification } from '../../models/index.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { badRequest, conflict, unauthorized } from '../../utils/AppError.js';
import { randomOpaqueToken, sha256Hex } from '../../utils/crypto.js';
import { slugifyFirmName } from '../../utils/normalize.js';
import { isValidTimezone } from '../../utils/time.js';
import { withTransaction } from '../../utils/transactions.js';
import { recordAudit } from '../../utils/audit.js';

const router = Router();
const REFRESH_COOKIE_NAME = 'cv_refresh';

const signupFirmSchema = z.object({
  firmName: z.string().trim().min(2).max(160),
  firmSlug: z.string().trim().min(2).max(60).optional(),
  timezone: z.string().default('Asia/Kolkata').refine(isValidTimezone, 'Invalid IANA timezone'),
  adminName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160).transform((s) => s.toLowerCase()),
  password: z.string().min(8).max(128),
  barCouncilId: z.string().trim().max(80).optional().default(''),
});

const loginSchema = z.object({
  firmSlug: z.string().trim().min(2).max(60).transform((s) => s.toLowerCase()),
  email: z.string().trim().email().max(160).transform((s) => s.toLowerCase()),
  password: z.string().min(1).max(128),
});

const acceptInviteSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(30).optional().default(''),
});

const signupClientSchema = z.object({
  firmSlug: z.string().trim().min(2).max(60).transform((s) => s.toLowerCase()),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160).transform((s) => s.toLowerCase()),
  phone: z.string().trim().max(30).optional().default(''),
  password: z.string().min(8).max(128),
  signupNote: z.string().trim().max(300).optional().default(''),
});

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      firmId: String(user.firmId),
      role: user.role,
      tokenVersion: user.tokenVersion,
    },
    env.JWT_ACCESS_SECRET,
    { algorithm: 'HS256', expiresIn: env.JWT_ACCESS_TTL },
  );
}

function setRefreshCookie(res, rawToken) {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SECURE ? 'none' : 'lax',
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SECURE ? 'none' : 'lax',
    path: '/api/v1/auth',
  });
}

async function issueRefreshToken({ user, familyId = crypto.randomUUID(), req, session = null }) {
  const rawToken = randomOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await RefreshToken.create(
    [
      {
        firmId: user.firmId,
        userId: user._id,
        familyId,
        tokenHash,
        expiresAt,
        createdByIp: req.ip || '',
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      },
    ],
    session ? { session } : {},
  );
  return { rawToken, tokenHash, familyId, expiresAt };
}

function userPayload(user, firm) {
  return {
    id: String(user._id),
    firmId: String(user.firmId),
    name: user.name,
    email: user.email,
    role: user.role,
    firm: {
      id: String(firm._id),
      name: firm.name,
      slug: firm.slug,
      defaultTimezone: firm.defaultTimezone,
    },
  };
}

const authLimiter = rateLimit({ scope: 'auth', max: 20, windowSeconds: 300 });

router.post(
  '/signup-firm',
  authLimiter,
  validate({ body: signupFirmSchema }),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const slug = slugifyFirmName(data.firmSlug || data.firmName);
    if (!slug || slug.length < 2) {
      throw badRequest('INVALID_SLUG', 'Could not derive a valid firm slug.');
    }

    const existingFirm = await Firm.findOne({ slug }).lean();
    if (existingFirm) {
      throw conflict('A law firm with this workspace slug already exists.', 'SLUG_TAKEN');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);

    const { firm, user, rawRefresh } = await withTransaction(async (session) => {
      const [createdFirm] = await Firm.create(
        [
          {
            name: data.firmName,
            slug,
            defaultTimezone: data.timezone,
            branding: { email: data.email },
          },
        ],
        { session },
      );

      const [createdUser] = await User.create(
        [
          {
            firmId: createdFirm._id,
            name: data.adminName,
            email: data.email,
            passwordHash,
            role: ROLES.FIRM_ADMIN,
            status: 'ACTIVE',
            barCouncilId: data.barCouncilId,
            lastLoginAt: new Date(),
          },
        ],
        { session },
      );

      const refresh = await issueRefreshToken({ user: createdUser, req, session });
      await recordAudit(
        {
          firmId: createdFirm._id,
          actorId: createdUser._id,
          actorRole: ROLES.FIRM_ADMIN,
          action: 'FIRM_SIGNED_UP',
          targetType: 'Firm',
          targetId: createdFirm._id,
          req,
          metadata: { slug },
        },
        { session },
      );
      return { firm: createdFirm, user: createdUser, rawRefresh: refresh.rawToken };
    });

    setRefreshCookie(res, rawRefresh);
    res.status(201).json({
      accessToken: signAccessToken(user),
      user: userPayload(user, firm),
    });
  }),
);

router.post(
  '/login',
  authLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { firmSlug, email, password } = req.body;
    const firm = await Firm.findOne({ slug: firmSlug, status: 'ACTIVE' }).lean();
    if (!firm) {
      throw unauthorized('Invalid firm slug, email, or password.', 'INVALID_CREDENTIALS');
    }

    const user = await User.findOne({ firmId: firm._id, email }).select('+passwordHash');
    if (!user) {
      await recordAudit({
        firmId: firm._id,
        actorRole: 'PUBLIC',
        action: 'AUTH_LOGIN_FAIL',
        req,
        metadata: { email, reason: 'USER_NOT_FOUND' },
      });
      throw unauthorized('Invalid firm slug, email, or password.', 'INVALID_CREDENTIALS');
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      await recordAudit({
        firmId: firm._id,
        actorId: user._id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_FAIL',
        req,
        metadata: { reason: 'BAD_PASSWORD' },
      });
      throw unauthorized('Invalid firm slug, email, or password.', 'INVALID_CREDENTIALS');
    }

    if (user.status === 'PENDING_APPROVAL') {
      throw unauthorized(
        'Your client registration is awaiting Firm Admin approval.',
        'PENDING_APPROVAL',
      );
    }
    if (user.status !== 'ACTIVE') {
      throw unauthorized('Your account is disabled. Contact your law firm.', 'ACCOUNT_DISABLED');
    }

    user.lastLoginAt = new Date();
    await user.save();
    const { rawToken } = await issueRefreshToken({ user, req });

    await recordAudit({
      firmId: firm._id,
      actorId: user._id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_SUCCESS',
      targetType: 'User',
      targetId: user._id,
      req,
    });

    setRefreshCookie(res, rawToken);
    res.json({
      accessToken: signAccessToken(user),
      user: userPayload(user, firm),
    });
  }),
);

router.post(
  '/refresh',
  authLimiter,
  asyncHandler(async (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawCookie) {
      throw unauthorized('Refresh token missing.', 'REFRESH_MISSING');
    }

    const tokenHash = sha256Hex(rawCookie);
    const existing = await RefreshToken.findOne({ tokenHash }).select('+tokenHash');
    if (!existing) {
      clearRefreshCookie(res);
      throw unauthorized('Invalid refresh token.', 'REFRESH_INVALID');
    }

    // Reuse detection: if a previously revoked token is presented again, compromise suspected!
    if (existing.revokedAt) {
      await RefreshToken.updateMany(
        { firmId: existing.firmId, familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      await recordAudit({
        firmId: existing.firmId,
        actorId: existing.userId,
        actorRole: 'SYSTEM',
        action: 'AUTH_TOKEN_REUSE_DETECTED',
        req,
        metadata: { familyId: existing.familyId },
      });
      clearRefreshCookie(res);
      throw unauthorized('Session compromised and revoked. Please log in again.', 'TOKEN_REUSE_DETECTED');
    }

    if (existing.expiresAt <= new Date()) {
      clearRefreshCookie(res);
      throw unauthorized('Refresh token expired.', 'REFRESH_EXPIRED');
    }

    const user = await User.findOne({ _id: existing.userId, firmId: existing.firmId, status: 'ACTIVE' });
    const firm = await Firm.findOne({ _id: existing.firmId, status: 'ACTIVE' }).lean();
    if (!user || !firm) {
      clearRefreshCookie(res);
      throw unauthorized('User or firm is inactive.');
    }

    // Rotate token atomically inside transaction
    const nextRefresh = await withTransaction(async (session) => {
      const created = await issueRefreshToken({
        user,
        familyId: existing.familyId,
        req,
        session,
      });
      await RefreshToken.updateOne(
        { _id: existing._id, revokedAt: null },
        { $set: { revokedAt: new Date(), replacedByTokenHash: created.tokenHash } },
        { session },
      );
      await recordAudit(
        {
          firmId: firm._id,
          actorId: user._id,
          actorRole: user.role,
          action: 'AUTH_TOKEN_REFRESH',
          req,
        },
        { session },
      );
      return created;
    });

    setRefreshCookie(res, nextRefresh.rawToken);
    res.json({
      accessToken: signAccessToken(user),
      user: userPayload(user, firm),
    });
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (rawCookie) {
      const tokenHash = sha256Hex(rawCookie);
      const doc = await RefreshToken.findOne({ tokenHash }).lean();
      if (doc) {
        await RefreshToken.updateMany(
          { firmId: doc.firmId, familyId: doc.familyId, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );
        await recordAudit({
          firmId: doc.firmId,
          actorId: doc.userId,
          actorRole: 'SYSTEM',
          action: 'AUTH_LOGOUT',
          req,
        });
      }
    }
    clearRefreshCookie(res);
    res.json({ ok: true });
  }),
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({
      user: {
        id: req.user.id,
        firmId: req.user.firmId,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        firm: req.firm,
      },
    });
  }),
);

router.post(
  '/invites/accept',
  authLimiter,
  validate({ body: acceptInviteSchema }),
  asyncHandler(async (req, res) => {
    const { token, name, password, phone } = req.body;
    const tokenHash = sha256Hex(token);
    const passwordHash = await bcrypt.hash(password, 12);

    const { firm, user, rawRefresh } = await withTransaction(async (session) => {
      const invite = await Invite.findOne({
        tokenHash,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
        .select('+tokenHash')
        .session(session);

      if (!invite) {
        throw badRequest('INVALID_INVITE', 'Invite token is invalid, expired, or already used.');
      }

      const targetFirm = await Firm.findOne({ _id: invite.firmId, status: 'ACTIVE' }).session(session);
      if (!targetFirm) {
        throw badRequest('FIRM_INACTIVE', 'This law firm is not active.');
      }

      const existingUser = await User.findOne({ firmId: invite.firmId, email: invite.email }).session(session);
      if (existingUser) {
        throw conflict('A user with this email already belongs to the firm.', 'USER_EXISTS');
      }

      const [createdUser] = await User.create(
        [
          {
            firmId: invite.firmId,
            name,
            email: invite.email,
            phone,
            passwordHash,
            role: invite.role,
            status: 'ACTIVE',
            lastLoginAt: new Date(),
          },
        ],
        { session },
      );

      if (invite.caseIds?.length) {
        const updateField = invite.role === ROLES.CLIENT ? 'clientIds' : 'assignedJuniorIds';
        if (invite.role === ROLES.CLIENT || invite.role === ROLES.JUNIOR_ADVOCATE) {
          await Case.updateMany(
            { _id: { $in: invite.caseIds }, firmId: invite.firmId },
            { $addToSet: { [updateField]: createdUser._id } },
            { session },
          );
        }
      }

      invite.acceptedAt = new Date();
      await invite.save({ session });

      const refresh = await issueRefreshToken({ user: createdUser, req, session });
      await recordAudit(
        {
          firmId: invite.firmId,
          actorId: createdUser._id,
          actorRole: createdUser.role,
          action: 'INVITE_ACCEPTED',
          targetType: 'Invite',
          targetId: invite._id,
          req,
        },
        { session },
      );

      return { firm: targetFirm, user: createdUser, rawRefresh: refresh.rawToken };
    });

    setRefreshCookie(res, rawRefresh);
    res.status(201).json({
      accessToken: signAccessToken(user),
      user: userPayload(user, firm),
    });
  }),
);

router.post(
  '/signup-client',
  authLimiter,
  validate({ body: signupClientSchema }),
  asyncHandler(async (req, res) => {
    const { firmSlug, name, email, phone, password, signupNote } = req.body;
    const firm = await Firm.findOne({ slug: firmSlug, status: 'ACTIVE' }).lean();
    if (!firm) {
      throw badRequest('FIRM_NOT_FOUND', 'No active law firm found with that workspace slug.');
    }

    const existing = await User.findOne({ firmId: firm._id, email }).lean();
    if (existing) {
      throw conflict('An account with this email already exists in this firm.', 'USER_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await withTransaction(async (session) => {
      const [created] = await User.create(
        [
          {
            firmId: firm._id,
            name,
            email,
            phone,
            passwordHash,
            role: ROLES.CLIENT,
            status: 'PENDING_APPROVAL',
            signupNote,
          },
        ],
        { session },
      );

      const admins = await User.find({
        firmId: firm._id,
        role: ROLES.FIRM_ADMIN,
        status: 'ACTIVE',
      })
        .select('_id')
        .session(session)
        .lean();

      if (admins.length > 0) {
        await Notification.insertMany(
          admins.map((a) => ({
            firmId: firm._id,
            userId: a._id,
            type: 'CLIENT_APPROVAL_REQUEST',
            title: `New Client Signup: ${name}`,
            message: `${name} (${email}) requested client access.${signupNote ? ` Note: ${signupNote}` : ''}`,
          })),
          { session },
        );
      }

      await recordAudit(
        {
          firmId: firm._id,
          actorId: created._id,
          actorRole: ROLES.CLIENT,
          action: 'CLIENT_SIGNUP_REQUESTED',
          targetType: 'User',
          targetId: created._id,
          req,
          metadata: { email },
        },
        { session },
      );
    });

    res.status(201).json({
      pendingApproval: true,
      message: `Registration sent to ${firm.name}. You can sign in once the Firm Admin approves your account and assigns your case.`,
    });
  }),
);

export default router;
