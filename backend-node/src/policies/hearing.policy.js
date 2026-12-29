import { ROLES } from '../config/constants.js';
import { forbidden } from '../utils/AppError.js';
import { canViewCase } from './case.policy.js';

export function assertCanWriteHearing(user, caseDoc) {
  if (user.role === ROLES.FIRM_ADMIN && String(caseDoc.firmId) === user.firmId) return;
  if (user.role === ROLES.JUNIOR_ADVOCATE && canViewCase(user, caseDoc)) return;
  throw forbidden('You are not authorized to schedule or update hearings for this case.');
}

export function assertCanExportCauseList(user) {
  if (user.role === ROLES.FIRM_ADMIN || user.role === ROLES.JUNIOR_ADVOCATE) return;
  throw forbidden('Clients cannot access firm-wide cause lists.');
}

export function projectHearingForRole(hearing, role) {
  const obj = typeof hearing.toObject === 'function' ? hearing.toObject() : { ...hearing };
  if (role === ROLES.CLIENT) {
    // Strictly hide internal advocate notes & clash diagnostics from clients
    delete obj.internalNotes;
    delete obj.clashWarning;
  }
  return obj;
}
