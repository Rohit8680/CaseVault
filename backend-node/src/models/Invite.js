import mongoose from 'mongoose';
import { ROLE_VALUES } from '../config/constants.js';

const inviteSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: ROLE_VALUES, required: true },
    caseIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Case' }],
    tokenHash: { type: String, required: true, select: false },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true },
);

inviteSchema.index({ tokenHash: 1 }, { unique: true });
inviteSchema.index({ firmId: 1, email: 1, acceptedAt: 1 });
inviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Invite = mongoose.model('Invite', inviteSchema);
