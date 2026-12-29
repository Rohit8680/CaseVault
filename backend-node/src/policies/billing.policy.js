import { ROLES } from '../config/constants.js';
import { forbidden } from '../utils/AppError.js';
import { canViewCase } from './case.policy.js';

export function assertCanViewCaseBilling(user, caseDoc) {
  if (user.role === ROLES.JUNIOR_ADVOCATE) {
    throw forbidden('Junior Advocates do not have access to billing information.');
  }
  if (!canViewCase(user, caseDoc)) {
    throw forbidden('You do not have access to billing for this case.');
  }
}

export function assertCanManageBilling(user) {
  if (user.role !== ROLES.FIRM_ADMIN) {
    throw forbidden('Only Firm Admin can create or edit fee milestones.');
  }
}
