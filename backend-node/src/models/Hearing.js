import mongoose from 'mongoose';
import { HEARING_STATUS } from '../config/constants.js';

const hearingSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    advocateId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    scheduledStartAt: { type: Date, required: true }, // Always UTC
    scheduledEndAt: { type: Date, required: true },   // Always UTC
    durationMinutes: { type: Number, required: true, min: 15, max: 480 },
    timezone: { type: String, required: true, default: 'Asia/Kolkata' },
    courtName: { type: String, required: true, trim: true, maxlength: 160 },
    courtroom: { type: String, trim: true, maxlength: 60, default: '' },
    purpose: { type: String, required: true, trim: true, maxlength: 300 },
    status: { type: String, enum: HEARING_STATUS, default: 'SCHEDULED' },
    outcomeSummary: { type: String, trim: true, maxlength: 2000, default: '' },
    internalNotes: { type: String, trim: true, maxlength: 2000, default: '' },
    clashWarning: {
      hasClash: { type: Boolean, default: false },
      conflictingHearingIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Hearing' }],
      acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      reason: { type: String, trim: true, maxlength: 500, default: '' },
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, strict: true },
);

hearingSchema.index({ firmId: 1, advocateId: 1, status: 1, scheduledStartAt: 1, scheduledEndAt: 1 });
hearingSchema.index({ firmId: 1, scheduledStartAt: 1, status: 1 });
hearingSchema.index({ firmId: 1, caseId: 1, scheduledStartAt: -1 });

export const Hearing = mongoose.model('Hearing', hearingSchema);
