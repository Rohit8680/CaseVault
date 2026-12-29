import { ROLES } from '../config/constants.js';
import { forbidden } from '../utils/AppError.js';

const extractId = (v) => (v && typeof v === 'object' && v._id ? String(v._id) : String(v));
const sameId = (a, b) => extractId(a) === extractId(b);

export function caseScopeFilter(user) {
  const base = { firmId: user.firmId };
  if (user.role === ROLES.FIRM_ADMIN) return base;
  if (user.role === ROLES.JUNIOR_ADVOCATE) {
    return { ...base, assignedJuniorIds: user.id };
  }
  return { ...base, clientIds: user.id };
}

export function canViewCase(user, caseDoc) {
  if (!caseDoc || !sameId(caseDoc.firmId, user.firmId)) return false;
  if (user.role === ROLES.FIRM_ADMIN) return true;
  if (user.role === ROLES.JUNIOR_ADVOCATE) {
    return (caseDoc.assignedJuniorIds || []).some((id) => sameId(id, user.id));
  }
  if (user.role === ROLES.CLIENT) {
    return (caseDoc.clientIds || []).some((id) => sameId(id, user.id));
  }
  return false;
}

export function assertCanViewCase(user, caseDoc) {
  if (!canViewCase(user, caseDoc)) {
    throw forbidden('You do not have access to this case.');
  }
}

export function canManageCase(user) {
  return user.role === ROLES.FIRM_ADMIN;
}

export function assertCanManageCase(user) {
  if (!canManageCase(user)) {
    throw forbidden('Only Firm Admin / Senior Advocate can modify case details or members.');
  }
}

export function projectCaseForRole(caseDoc, role) {
  const obj = typeof caseDoc.toObject === 'function' ? caseDoc.toObject() : { ...caseDoc };
  if (role === ROLES.CLIENT) {
    // Clients must never see internal conflict override reasons
    delete obj.conflictAcknowledged;
    delete obj.oppositePartyNormalized;
  }
  return obj;
}
