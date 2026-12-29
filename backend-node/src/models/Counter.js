import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    key: { type: String, required: true, trim: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, strict: true },
);

counterSchema.index({ firmId: 1, key: 1 }, { unique: true });

export const Counter = mongoose.model('Counter', counterSchema);
