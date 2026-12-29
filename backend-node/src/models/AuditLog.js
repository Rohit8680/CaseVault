import mongoose from 'mongoose';
import { AUDIT_ACTIONS } from '../config/constants.js';

const auditLogSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', default: null },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: {
      type: String,
      enum: ['FIRM_ADMIN', 'JUNIOR_ADVOCATE', 'CLIENT', 'SYSTEM', 'WEBHOOK', 'PUBLIC'],
      required: true,
    },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    targetType: { type: String, default: '' },
    targetId: { type: String, default: '' },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    requestId: { type: String, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    occurredAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: false, strict: true },
);

// Application-level append-only enforcement (pair with DB-level insert+find user privileges!)
const BLOCKED_MUTATIONS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findByIdAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findByIdAndDelete',
];

for (const hook of BLOCKED_MUTATIONS) {
  auditLogSchema.pre(hook, function blockAuditMutation(next) {
    next(new Error(`AuditLog is append-only: operation "${hook}" is forbidden.`));
  });
}

auditLogSchema.index({ firmId: 1, occurredAt: -1 });
auditLogSchema.index({ firmId: 1, caseId: 1, occurredAt: -1 });
auditLogSchema.index({ firmId: 1, action: 1, occurredAt: -1 });
auditLogSchema.index({ firmId: 1, actorId: 1, occurredAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
