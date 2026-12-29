import { Router } from 'express';
import { ROLES } from '../../config/constants.js';
import { Case, FeeMilestone, Hearing, Notification, Task } from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { caseScopeFilter } from '../../policies/case.policy.js';
import { notFound } from '../../utils/AppError.js';

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await Notification.find({ firmId: req.user.firmId, userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const unreadCount = items.filter((i) => !i.isRead).length;
    res.json({ notifications: items, unreadCount });
  }),
);

notificationsRouter.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, firmId: req.user.firmId, userId: req.user.id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true },
    ).lean();
    if (!updated) throw notFound('Notification not found.');
    res.json({ notification: updated });
  }),
);

export const dashboardRouter = Router();
dashboardRouter.use(authenticate);

dashboardRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const scope = caseScopeFilter(req.user);
    const accessibleCases = await Case.find({ ...scope, isArchived: false })
      .select('_id caseNumber title stage nextHearingAt')
      .lean();
    const caseIds = accessibleCases.map((c) => c._id);

    const now = new Date();
    const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [upcomingHearings, pendingTasksCount, escalatedTasksCount, clashesCount, unreadNotifications] =
      await Promise.all([
        Hearing.find({
          firmId: req.user.firmId,
          caseId: { $in: caseIds },
          status: 'SCHEDULED',
          scheduledStartAt: { $gte: now, $lte: nextWeek },
        })
          .populate('caseId', 'caseNumber title')
          .populate('advocateId', 'name')
          .sort({ scheduledStartAt: 1 })
          .limit(8)
          .lean(),
        req.user.role === ROLES.CLIENT
          ? 0
          : Task.countDocuments({
              firmId: req.user.firmId,
              ...(req.user.role === ROLES.JUNIOR_ADVOCATE ? { assignedTo: req.user.id } : {}),
              status: { $in: ['PENDING', 'IN_PROGRESS'] },
            }),
        req.user.role === ROLES.FIRM_ADMIN
          ? Task.countDocuments({
              firmId: req.user.firmId,
              isEscalated: true,
              status: { $in: ['PENDING', 'IN_PROGRESS'] },
            })
          : 0,
        req.user.role === ROLES.CLIENT
          ? 0
          : Hearing.countDocuments({
              firmId: req.user.firmId,
              caseId: { $in: caseIds },
              status: 'SCHEDULED',
              'clashWarning.hasClash': true,
              scheduledStartAt: { $gte: now },
            }),
        Notification.countDocuments({
          firmId: req.user.firmId,
          userId: req.user.id,
          isRead: false,
        }),
      ]);

    let billing = null;
    if (req.user.role === ROLES.FIRM_ADMIN || req.user.role === ROLES.CLIENT) {
      const milestones = await FeeMilestone.find({
        firmId: req.user.firmId,
        caseId: { $in: caseIds },
        status: { $ne: 'CANCELLED' },
      })
        .select('amountPaise status')
        .lean();
      billing = {
        duePaise: milestones.filter((m) => m.status !== 'PAID').reduce((s, m) => s + m.amountPaise, 0),
        paidPaise: milestones.filter((m) => m.status === 'PAID').reduce((s, m) => s + m.amountPaise, 0),
        dueCount: milestones.filter((m) => m.status !== 'PAID').length,
      };
    }

    res.json({
      role: req.user.role,
      stats: {
        activeCases: accessibleCases.length,
        upcomingHearings7d: upcomingHearings.length,
        pendingTasks: pendingTasksCount,
        escalatedTasks: escalatedTasksCount,
        courtClashes: clashesCount,
        unreadNotifications,
      },
      billing,
      upcomingHearings: upcomingHearings.map((h) => ({
        _id: h._id,
        caseId: h.caseId,
        advocateId: h.advocateId,
        scheduledStartAt: h.scheduledStartAt,
        scheduledEndAt: h.scheduledEndAt,
        courtName: h.courtName,
        purpose: h.purpose,
        ...(req.user.role !== ROLES.CLIENT ? { hasClash: Boolean(h.clashWarning?.hasClash) } : {}),
      })),
    });
  }),
);
