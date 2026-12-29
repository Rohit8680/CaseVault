import mongoose from 'mongoose';
import { CASE_CATEGORIES, CASE_STAGES } from '../config/constants.js';

const stageHistoryEntry = new mongoose.Schema(
  {
    stage: { type: String, enum: CASE_STAGES, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false },
);

const caseSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseNumber: { type: String, required: true, trim: true, maxlength: 80 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    courtName: { type: String, required: true, trim: true, maxlength: 160 },
    courtroom: { type: String, trim: true, maxlength: 60, default: '' },
    judgeName: { type: String, trim: true, maxlength: 120, default: '' },
    category: { type: String, enum: CASE_CATEGORIES, required: true },
    matterType: { type: String, trim: true, maxlength: 120, default: '' },
    applicableSections: { type: String, trim: true, maxlength: 240, default: '' },
    oppositeParty: { type: String, required: true, trim: true, maxlength: 200 },
    oppositePartyNormalized: { type: String, required: true, trim: true },
    conflictAcknowledged: {
      status: { type: String, enum: ['NONE', 'WARNED_OVERRIDDEN'], default: 'NONE' },
      matchedCaseIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Case' }],
      reason: { type: String, trim: true, maxlength: 500, default: '' },
      acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      acknowledgedAt: { type: Date, default: null },
    },
    stage: { type: String, enum: CASE_STAGES, default: 'FILED' },
    stageHistory: { type: [stageHistoryEntry], default: [] },
    leadAdvocateId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedJuniorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    clientIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    nextHearingAt: { type: Date, default: null },
    filedAt: { type: Date, required: true, default: () => new Date() },
    isArchived: { type: Boolean, default: false },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  { timestamps: true, strict: true },
);

caseSchema.index({ firmId: 1, caseNumber: 1 }, { unique: true });
caseSchema.index({ firmId: 1, oppositePartyNormalized: 1 });
caseSchema.index({ firmId: 1, assignedJuniorIds: 1, stage: 1 });
caseSchema.index({ firmId: 1, clientIds: 1 });
caseSchema.index({ firmId: 1, stage: 1, nextHearingAt: 1 });

export const Case = mongoose.model('Case', caseSchema);
