import mongoose from 'mongoose';

const documentVersionSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    versionNumber: { type: Number, required: true, min: 1 },
    originalFileName: { type: String, required: true, trim: true, maxlength: 160 },
    storageKey: { type: String, required: true },
    storageProvider: { type: String, enum: ['LOCAL', 'S3'], required: true, default: 'LOCAL' },
    mimeType: { type: String, enum: ['application/pdf'], required: true, default: 'application/pdf' },
    sizeBytes: { type: Number, required: true, min: 1 },
    pageCount: { type: Number, required: true, min: 1 },
    sha256Hex: { type: String, required: true, lowercase: true, match: /^[a-f0-9]{64}$/ },
    // Fail-closed: EVERY new version starts hidden from client (sharing v1 never leaks v2!)
    isClientVisible: { type: Boolean, required: true, default: false },
    visibilityChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    visibilityChangedAt: { type: Date, default: null },
    uploadNote: { type: String, trim: true, maxlength: 500, default: '' },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    uploadedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true, strict: true },
);

documentVersionSchema.index({ firmId: 1, documentId: 1, versionNumber: 1 }, { unique: true });
documentVersionSchema.index({ storageKey: 1 }, { unique: true });
documentVersionSchema.index({ firmId: 1, caseId: 1, isClientVisible: 1, uploadedAt: -1 });
// Non-unique: two firms might upload the exact same blank court PDF template
documentVersionSchema.index({ sha256Hex: 1 });

export const DocumentVersion = mongoose.model('DocumentVersion', documentVersionSchema);
