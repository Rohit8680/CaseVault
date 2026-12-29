import mongoose from 'mongoose';

const reminderLogSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    sourceType: { type: String, enum: ['HEARING', 'TASK'], required: true },
    sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    reminderType: {
      type: String,
      enum: ['HEARING_7D', 'HEARING_1D', 'TASK_OVERDUE_ESCALATION'],
      required: true,
    },
    recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    channelsSent: [{ type: String, enum: ['IN_APP', 'EMAIL'] }],
    sentAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true, strict: true },
);

reminderLogSchema.index(
  { firmId: 1, sourceType: 1, sourceId: 1, reminderType: 1, recipientUserId: 1 },
  { unique: true },
);

export const ReminderLog = mongoose.model('ReminderLog', reminderLogSchema);
