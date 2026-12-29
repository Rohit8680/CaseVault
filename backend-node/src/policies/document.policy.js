import { ROLES } from '../config/constants.js';
import { forbidden } from '../utils/AppError.js';
import { canViewCase } from './case.policy.js';

export function assertCanUploadDocument(user, caseDoc) {
  if (user.role === ROLES.FIRM_ADMIN && String(caseDoc.firmId) === user.firmId) return;
  if (user.role === ROLES.JUNIOR_ADVOCATE && canViewCase(user, caseDoc)) return;
  throw forbidden('You are not permitted to upload documents for this case.');
}

export function assertCanChangeVisibility(user) {
  if (user.role !== ROLES.FIRM_ADMIN) {
    throw forbidden('Only Firm Admin can share or hide document versions from clients.');
  }
}

export function assertCanDownloadVersion(user, caseDoc, versionDoc) {
  if (!canViewCase(user, caseDoc)) {
    throw forbidden('You do not have access to this case.');
  }
  if (String(versionDoc.firmId) !== user.firmId || String(versionDoc.caseId) !== String(caseDoc._id)) {
    throw forbidden('Document version tenant mismatch.');
  }
  if (user.role === ROLES.CLIENT && versionDoc.isClientVisible !== true) {
    // Explicit fail-closed version-level isolation
    throw forbidden('This document version is internal and not shared with clients.');
  }
}

export function assertCanBuildBriefPack(user, caseDoc) {
  if (user.role === ROLES.FIRM_ADMIN && String(caseDoc.firmId) === user.firmId) return;
  if (user.role === ROLES.JUNIOR_ADVOCATE && canViewCase(user, caseDoc)) return;
  throw forbidden('Clients cannot generate internal courtroom brief packs.');
}
