import mongoose from 'mongoose';
import { TASK_PRIORITY, TASK_STATUS } from '../config/constants.js';

const taskSchema = new mongoose.Schema(
  {
    firmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Firm', required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    dueAt: { type: Date, required: true }, // Always UTC
    priority: { type: String, enum: TASK_PRIORITY, default: 'MEDIUM' },
    status: { type: String, enum: TASK_STATUS, default: 'PENDING' },
    completedAt: { type: Date, default: null },
    isEscalated: { type: Boolean, default: false },
    escalatedAt: { type: Date, default: null },
    escalatedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, strict: true },
);

taskSchema.index({ firmId: 1, status: 1, isEscalated: 1, dueAt: 1 });
taskSchema.index({ firmId: 1, assignedTo: 1, status: 1, dueAt: 1 });
taskSchema.index({ firmId: 1, caseId: 1, dueAt: 1 });

export const Task = mongoose.model('Task', taskSchema);
