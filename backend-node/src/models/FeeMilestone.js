import mongoose from 'mongoose';
import { MILESTONE_STATUS } from '../config/constants.js';

const feeMilestoneSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    amountPaise: {
      type: Number,
      required: true,
      min: 100,
      validate: { validator: Number.isInteger, message: 'amountPaise must be an integer.' },
    },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    dueAt: { type: Date, default: null },
    status: { type: String, enum: MILESTONE_STATUS, default: 'DUE' },
    paidAt: { type: Date, default: null },
    receiptNumber: { type: String, trim: true, default: undefined },
    receiptStorageKey: { type: String, default: null },
    receiptSha256Hex: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, strict: true },
);

feeMilestoneSchema.index({ firmId: 1, caseId: 1, status: 1, dueAt: 1 });
// Use partialFilterExpression (not sparse:true) because firmId is always present on compound index
feeMilestoneSchema.index(
  { firmId: 1, receiptNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { receiptNumber: { $type: 'string' } },
  },
);

export const FeeMilestone = mongoose.model('FeeMilestone', feeMilestoneSchema);
