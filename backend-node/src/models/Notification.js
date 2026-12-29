import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: [
        'HEARING_REMINDER',
        'TASK_ASSIGNED',
        'TASK_ESCALATED',
        'DOC_SHARED',
        'STAGE_UPDATED',
        'PAYMENT_CAPTURED',
        'CLIENT_APPROVAL_REQUEST',
      ],
      required: true,
    },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 600 },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', default: null },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true },
);

notificationSchema.index({ firmId: 1, userId: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
