import crypto from 'node:crypto';
import cron from 'node-cron';
import { getRedisStore } from '../config/redis.js';
import { Case, Hearing, Notification, ReminderLog, Task, User } from '../models/index.js';
import { sendEmail } from '../clients/mailerClient.js';
import { recordAudit } from '../utils/audit.js';
import { withTransaction } from '../utils/transactions.js';
import { logger } from '../utils/logger.js';

async function withRedisLock(lockKey, ttlMs, fn) {
  const store = getRedisStore();
  const lockValue = crypto.randomUUID();
  const acquired = await store.setLock(lockKey, lockValue, ttlMs);
  if (!acquired) {
    logger.info('Cron lock already held — skipping run', { lockKey });
    return { skipped: true };
  }
  try {
    return await fn();
  } finally {
    await store.releaseLock(lockKey, lockValue);
  }
}

export async function runHearingRemindersJob() {
  return withRedisLock('lock:job:hearing_reminders', 120_000, async () => {
    const now = new Date();
    const windows = [
      { type: 'HEARING_1D', minMs: 0, maxMs: 24 * 60 * 60 * 1000, label: 'within 24 hours' },
      { type: 'HEARING_7D', minMs: 6 * 24 * 60 * 60 * 1000, maxMs: 7 * 24 * 60 * 60 * 1000, label: 'in 7 days' },
    ];
    let sent = 0;

    for (const w of windows) {
      const hearings = await Hearing.find({
        status: 'SCHEDULED',
        scheduledStartAt: {
          $gte: new Date(now.getTime() + w.minMs),
          $lte: new Date(now.getTime() + w.maxMs),
        },
      })
        .populate('caseId', 'caseNumber title clientIds assignedJuniorIds leadAdvocateId')
        .lean();

      for (const h of hearings) {
        if (!h.caseId) continue;
        const recipients = [
          ...new Set(
            [
              String(h.advocateId),
              String(h.caseId.leadAdvocateId),
              ...(h.caseId.assignedJuniorIds || []).map(String),
              ...(h.caseId.clientIds || []).map(String),
            ].filter(Boolean),
          ),
        ];

        for (const uid of recipients) {
          try {
            // MongoDB unique index guarantees zero duplicate reminders even if Redis restarts!
            await ReminderLog.create({
              firmId: h.firmId,
              sourceType: 'HEARING',
              sourceId: h._id,
              reminderType: w.type,
              recipientUserId: uid,
              channelsSent: ['IN_APP', 'EMAIL'],
            });
          } catch (err) {
            if (err.code === 11000) continue; // Already sent
            throw err;
          }

          await Notification.create({
            firmId: h.firmId,
            userId: uid,
            type: 'HEARING_REMINDER',
            title: `Upcoming hearing ${w.label}: ${h.caseId.caseNumber}`,
            message: `${h.caseId.title} at ${h.courtName} (${h.purpose}).`,
            caseId: h.caseId._id,
          });
          const user = await User.findById(uid).select('email').lean();
          if (user?.email) {
            await sendEmail({
              to: user.email,
              subject: `[CaseVault] Hearing reminder ${w.label}: ${h.caseId.caseNumber}`,
              text: `Reminder for ${h.caseId.title} at ${h.courtName} scheduled for ${h.scheduledStartAt.toISOString()} (UTC).`,
            });
          }
          sent += 1;
        }
      }
    }
    return { sent };
  });
}

export async function runTaskEscalationJob() {
  return withRedisLock('lock:job:task_escalation', 120_000, async () => {
    const overdueTasks = await Task.find({
      status: { $in: ['PENDING', 'IN_PROGRESS'] },
      isEscalated: false,
      dueAt: { $lt: new Date() },
    }).lean();

    let escalated = 0;
    for (const task of overdueTasks) {
      const caseDoc = await Case.findOne({ _id: task.caseId, firmId: task.firmId })
        .select('caseNumber leadAdvocateId')
        .lean();
      if (!caseDoc?.leadAdvocateId) continue;

      try {
        await withTransaction(async (session) => {
          await ReminderLog.create(
            [
              {
                firmId: task.firmId,
                sourceType: 'TASK',
                sourceId: task._id,
                reminderType: 'TASK_OVERDUE_ESCALATION',
                recipientUserId: caseDoc.leadAdvocateId,
                channelsSent: ['IN_APP', 'EMAIL'],
              },
            ],
            { session },
          );
          await Task.updateOne(
            { _id: task._id, firmId: task.firmId, isEscalated: false },
            {
              $set: {
                isEscalated: true,
                escalatedAt: new Date(),
                escalatedTo: caseDoc.leadAdvocateId,
              },
            },
            { session },
          );
          await Notification.create(
            [
              {
                firmId: task.firmId,
                userId: caseDoc.leadAdvocateId,
                type: 'TASK_ESCALATED',
                title: `Overdue task escalated: ${task.title}`,
                message: `Task on case ${caseDoc.caseNumber} missed deadline ${task.dueAt.toISOString()}.`,
                caseId: task.caseId,
              },
            ],
            { session },
          );
          await recordAudit(
            {
              firmId: task.firmId,
              caseId: task.caseId,
              actorRole: 'SYSTEM',
              action: 'TASK_ESCALATED',
              targetType: 'Task',
              targetId: task._id,
              metadata: { escalatedTo: String(caseDoc.leadAdvocateId) },
            },
            { session },
          );
        });
        escalated += 1;
      } catch (err) {
        if (err.code === 11000) continue;
        logger.error('Task escalation failed', { taskId: String(task._id), error: err.message });
      }
    }
    return { escalated };
  });
}

export function startScheduler() {
  // Run every 15 minutes
  cron.schedule('*/15 * * * *', () => {
    runHearingRemindersJob().catch((e) => logger.error('Hearing reminder job error', { error: e.message }));
    runTaskEscalationJob().catch((e) => logger.error('Task escalation job error', { error: e.message }));
  });
  logger.info('Scheduled jobs registered (every 15 min: hearing reminders & task escalation).');
}
