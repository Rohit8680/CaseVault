import { AuditLog } from '../models/AuditLog.js';

const SENSITIVE_KEYS = /password|token|secret|signature|authorization|cookie|hash/i;

function sanitizeMetadata(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEYS.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export async function recordAudit(
  { firmId, caseId = null, actorId = null, actorRole, action, targetType = '', targetId = '', req = null, metadata = {} },
  { session = null } = {},
) {
  const doc = {
    firmId,
    caseId,
    actorId,
    actorRole,
    action,
    targetType,
    targetId: targetId ? String(targetId) : '',
    ip: req?.ip || req?.socket?.remoteAddress || '',
    userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200),
    requestId: req?.requestId || '',
    metadata: sanitizeMetadata(metadata),
    occurredAt: new Date(),
  };
  await AuditLog.create([doc], session ? { session } : {});
}
