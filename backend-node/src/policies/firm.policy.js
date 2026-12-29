import { ROLES } from '../config/constants.js';
import { forbidden } from '../utils/AppError.js';

export function assertFirmAdmin(user) {
  if (user.role !== ROLES.FIRM_ADMIN) {
    throw forbidden('Firm Admin privileges required.');
  }
}

export function assertTeamDirectoryAccess(user) {
  if (user.role === ROLES.CLIENT) {
    throw forbidden('Clients cannot view firm team directory.');
  }
}
