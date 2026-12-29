import { Router } from 'express';
import { z } from 'zod';
import { ROLES, TASK_PRIORITY, TASK_STATUS } from '../../config/constants.js';
import { Case, Notification, Task, User } from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import {
  assertCanCreateTask,
  assertCanListTasks,
  assertCanUpdateTask,
} from '../../policies/task.policy.js';
import { badRequest, notFound } from '../../utils/AppError.js';
import { recordAudit } from '../../utils/audit.js';

const router = Router();
router.use(authenticate);

const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  assignedTo: z.string().regex(/^[0-9a-fA-F]{24}$/),
  dueAt: z.string().datetime(),
  priority: z.enum(TASK_PRIORITY).optional().default('MEDIUM'),
});

const updateTaskSchema = z.object({
  status: z.enum(TASK_STATUS).optional(),
  priority: z.enum(TASK_PRIORITY).optional(),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  dueAt: z.string().datetime().optional(),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    assertCanListTasks(req.user);
    const filter = { firmId: req.user.firmId };
    if (req.user.role === ROLES.JUNIOR_ADVOCATE) {
      filter.assignedTo = req.user.id;
    }
    if (req.query.caseId) filter.caseId = req.query.caseId;
    if (req.query.escalated === 'true') filter.isEscalated = true;
    if (req.query.status && TASK_STATUS.includes(req.query.status)) filter.status = req.query.status;

    const tasks = await Task.find(filter)
      .populate('caseId', 'caseNumber title')
      .populate('assignedTo', 'name email role')
      .populate('escalatedTo', 'name email')
      .sort({ isEscalated: -1, dueAt: 1 })
      .limit(150)
      .lean();
    res.json({ tasks });
  }),
);

export const createCaseTaskHandler = [
  validate({ body: createTaskSchema }),
  asyncHandler(async (req, res) => {
    assertCanCreateTask(req.user);
    const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
    if (!caseDoc) throw notFound('Case not found.');

    const assignee = await User.findOne({
      _id: req.body.assignedTo,
      firmId: req.user.firmId,
      role: { $in: [ROLES.JUNIOR_ADVOCATE, ROLES.FIRM_ADMIN] },
      status: 'ACTIVE',
    }).lean();
    if (!assignee) throw badRequest('INVALID_ASSIGNEE', 'Task assignee must be an active advocate in your firm.');

    const task = await Task.create({
      firmId: req.user.firmId,
      caseId: caseDoc._id,
      title: req.body.title,
      description: req.body.description,
      assignedTo: assignee._id,
      createdBy: req.user.id,
      dueAt: new Date(req.body.dueAt),
      priority: req.body.priority,
    });

    await Notification.create({
      firmId: req.user.firmId,
      userId: assignee._id,
      type: 'TASK_ASSIGNED',
      title: `New task: ${task.title}`,
      message: `Assigned on case ${caseDoc.caseNumber}. Due ${task.dueAt.toISOString()}.`,
      caseId: caseDoc._id,
    });

    await recordAudit({
      firmId: req.user.firmId,
      caseId: caseDoc._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'TASK_CREATED',
      targetType: 'Task',
      targetId: task._id,
      req,
      metadata: { assignedTo: String(assignee._id), priority: task.priority },
    });

    res.status(201).json({ task });
  }),
];

router.patch(
  '/:taskId',
  validate({ body: updateTaskSchema }),
  asyncHandler(async (req, res) => {
    const task = await Task.findOne({ _id: req.params.taskId, firmId: req.user.firmId });
    if (!task) throw notFound('Task not found.');
    assertCanUpdateTask(req.user, task);

    // Junior can only change status to IN_PROGRESS or COMPLETED on their own tasks
    if (req.user.role === ROLES.JUNIOR_ADVOCATE) {
      if (req.body.status && !['IN_PROGRESS', 'COMPLETED'].includes(req.body.status)) {
        throw badRequest('INVALID_STATUS', 'Junior Advocates can only mark tasks IN_PROGRESS or COMPLETED.');
      }
      if (req.body.status) task.status = req.body.status;
    } else {
      if (req.body.status) task.status = req.body.status;
      if (req.body.priority) task.priority = req.body.priority;
      if (req.body.title) task.title = req.body.title;
      if (req.body.description !== undefined) task.description = req.body.description;
      if (req.body.dueAt) task.dueAt = new Date(req.body.dueAt);
    }

    if (task.status === 'COMPLETED' && !task.completedAt) {
      task.completedAt = new Date();
    }
    await task.save();

    await recordAudit({
      firmId: req.user.firmId,
      caseId: task.caseId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'TASK_UPDATED',
      targetType: 'Task',
      targetId: task._id,
      req,
      metadata: { status: task.status },
    });

    res.json({ task });
  }),
);

router.delete(
  '/:taskId',
  asyncHandler(async (req, res) => {
    assertCanCreateTask(req.user);
    const task = await Task.findOneAndUpdate(
      { _id: req.params.taskId, firmId: req.user.firmId },
      { $set: { status: 'CANCELLED' } },
      { new: true },
    ).lean();
    if (!task) throw notFound('Task not found.');
    await recordAudit({
      firmId: req.user.firmId,
      caseId: task.caseId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'TASK_CANCELLED',
      targetType: 'Task',
      targetId: task._id,
      req,
    });
    res.json({ ok: true, task });
  }),
);

export default router;
