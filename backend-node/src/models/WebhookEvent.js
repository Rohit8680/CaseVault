import mongoose from 'mongoose';

const webhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['RAZORPAY'], required: true },
    providerEventId: { type: String, required: true, trim: true },
    eventType: { type: String, required: true, trim: true },
    signatureVerified: { type: Boolean, required: true },
    payloadSha256: { type: String, required: true },
    processedAt: { type: Date, required: true, default: () => new Date() },
    status: { type: String, enum: ['PROCESSED', 'IGNORED', 'FAILED'], required: true },
  },
  { timestamps: true, strict: true },
);

webhookEventSchema.index({ provider: 1, providerEventId: 1 }, { unique: true });

export const WebhookEvent = mongoose.model('WebhookEvent', webhookEventSchema);
