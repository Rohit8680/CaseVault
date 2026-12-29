import mongoose from 'mongoose';
import { PAYMENT_STATUS } from '../config/constants.js';

const paymentTransactionSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    milestoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeMilestone', required: true },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 120 },
    razorpayOrderId: { type: String, required: true, trim: true },
    razorpayPaymentId: { type: String, trim: true, default: undefined },
    amountPaise: {
      type: Number,
      required: true,
      min: 100,
      validate: { validator: Number.isInteger, message: 'amountPaise must be an integer.' },
    },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    status: { type: String, enum: PAYMENT_STATUS, default: 'CREATED' },
    failureReason: { type: String, default: '' },
    capturedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true },
);

paymentTransactionSchema.index({ firmId: 1, idempotencyKey: 1 }, { unique: true });
paymentTransactionSchema.index({ razorpayOrderId: 1 }, { unique: true });
paymentTransactionSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });
paymentTransactionSchema.index({ firmId: 1, milestoneId: 1, status: 1 });

export const PaymentTransaction = mongoose.model('PaymentTransaction', paymentTransactionSchema);
