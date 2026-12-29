import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Firm } from '../models/Firm.js';
import { unauthorized } from '../utils/AppError.js';
import { asyncHandler } from './asyncHandler.js';

export const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw unauthorized('Missing Bearer access token.');
  }
  const token = authHeader.slice(7).trim();
  let payload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw unauthorized('Access token is invalid or expired.', 'TOKEN_EXPIRED');
  }

  const user = await User.findOne({
    _id: payload.sub,
    firmId: payload.firmId,
    status: 'ACTIVE',
  })
    .select('_id firmId name email role status tokenVersion')
    .lean();

  if (!user || user.tokenVersion !== payload.tokenVersion) {
    throw unauthorized('Session has been revoked or user is inactive.', 'TOKEN_REVOKED');
  }

  const firm = await Firm.findOne({ _id: user.firmId, status: 'ACTIVE' })
    .select('_id name slug defaultTimezone hearingDefaultDurationMinutes branding')
    .lean();
  if (!firm) {
    throw unauthorized('Firm account is inactive.', 'FIRM_INACTIVE');
  }

  req.user = {
    id: String(user._id),
    firmId: String(user.firmId),
    name: user.name,
    email: user.email,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };
  req.firm = {
    id: String(firm._id),
    name: firm.name,
    slug: firm.slug,
    defaultTimezone: firm.defaultTimezone,
    hearingDefaultDurationMinutes: firm.hearingDefaultDurationMinutes,
    branding: firm.branding || {},
  };
  next();
});
