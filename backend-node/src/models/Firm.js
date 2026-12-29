import mongoose from 'mongoose';

const firmSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 60 },
    registrationNumber: { type: String, trim: true, maxlength: 80, default: '' },
    defaultTimezone: { type: String, required: true, default: 'Asia/Kolkata' },
    hearingDefaultDurationMinutes: { type: Number, default: 60, min: 15, max: 480 },
    plan: { type: String, enum: ['FREE_TRIAL', 'STANDARD', 'PRO'], default: 'STANDARD' },
    status: { type: String, enum: ['ACTIVE', 'SUSPENDED'], default: 'ACTIVE' },
    branding: {
      address: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      email: { type: String, trim: true, lowercase: true, default: '' },
      receiptPrefix: { type: String, trim: true, uppercase: true, default: 'CV', maxlength: 8 },
    },
  },
  { timestamps: true, strict: true },
);

firmSchema.index({ slug: 1 }, { unique: true });

export const Firm = mongoose.model('Firm', firmSchema);
