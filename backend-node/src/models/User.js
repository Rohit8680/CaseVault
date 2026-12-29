import mongoose from 'mongoose';
import { ROLE_VALUES } from '../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 160 },
    phone: { type: String, trim: true, default: '' },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLE_VALUES, required: true },
    status: { type: String, enum: ['ACTIVE', 'INVITED', 'PENDING_APPROVAL', 'DISABLED'], default: 'ACTIVE' },
    signupNote: { type: String, trim: true, maxlength: 300, default: '' },
    barCouncilId: { type: String, trim: true, default: '' },
    tokenVersion: { type: Number, default: 0, min: 0 },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true },
);

userSchema.index({ firmId: 1, email: 1 }, { unique: true });
userSchema.index({ firmId: 1, role: 1, status: 1 });

export const User = mongoose.model('User', userSchema);
