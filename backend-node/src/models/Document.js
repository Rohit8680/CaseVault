import mongoose from 'mongoose';
import { DOC_TYPES } from '../config/constants.js';

const documentSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    docType: { type: String, enum: DOC_TYPES, required: true },
    latestVersionNumber: { type: Number, required: true, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true, strict: true },
);

documentSchema.index({ firmId: 1, caseId: 1, createdAt: -1 });
documentSchema.index({ firmId: 1, caseId: 1, docType: 1 });

export const Document = mongoose.model('Document', documentSchema);
