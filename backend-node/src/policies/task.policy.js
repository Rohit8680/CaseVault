import { ROLES } from '../config/constants.js';
import { forbidden } from '../utils/AppError.js';

export function assertCanListTasks(user) {
  if (user.role === ROLES.CLIENT) {
    throw forbidden('Clients cannot access internal law firm tasks.');
  }
}

export function assertCanCreateTask(user) {
  if (user.role !== ROLES.FIRM_ADMIN) {
    throw forbidden('Only Firm Admin can assign or cancel tasks.');
  }
}

const extractId = (v) => (v && typeof v === 'object' && v._id ? String(v._id) : String(v));

export function assertCanUpdateTask(user, taskDoc) {
  if (extractId(taskDoc.firmId) !== user.firmId) {
    throw forbidden('Task does not belong to your firm.');
  }
  if (user.role === ROLES.FIRM_ADMIN) return;
  if (user.role === ROLES.JUNIOR_ADVOCATE && extractId(taskDoc.assignedTo) === user.id) return;
  throw forbidden('You can only update tasks assigned to you.');
}
