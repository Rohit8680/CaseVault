import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../../config/constants.js';
import {
  Case,
  Counter,
  FeeMilestone,
  Firm,
  Notification,
  PaymentTransaction,
  User,
  WebhookEvent,
} from '../../models/index.js';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { assertCanManageBilling, assertCanViewCaseBilling } from '../../policies/billing.policy.js';
import { razorpayClient } from '../../clients/razorpayClient.js';
import { javaDocClient } from '../../clients/javaDocClient.js';
import { generateRandomPdfKey, storage } from '../../storage/storageAdapter.js';
import { badRequest, conflict, notFound, unauthorized } from '../../utils/AppError.js';
import { sha256Hex } from '../../utils/crypto.js';
import { formatInTimezone } from '../../utils/time.js';
import { withTransaction } from '../../utils/transactions.js';
import { recordAudit } from '../../utils/audit.js';
import { logger } from '../../utils/logger.js';

const router = Router();
router.use(authenticate);

const createMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional().default(''),
  amountPaise: z.number().int().min(100).max(1_000_000_000),
  dueAt: z.string().datetime().optional(),
});

const updateMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(500).optional(),
  amountPaise: z.number().int().min(100).max(1_000_000_000).optional(),
  dueAt: z.string().datetime().optional(),
  status: z.enum(['DUE', 'CANCELLED']).optional(),
});

export const listCaseMilestonesHandler = asyncHandler(async (req, res) => {
  const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
  if (!caseDoc) throw notFound('Case not found.');
  assertCanViewCaseBilling(req.user, caseDoc);

  const milestones = await FeeMilestone.find({ firmId: req.user.firmId, caseId: caseDoc._id })
    .sort({ createdAt: -1 })
    .lean();
  res.json({ milestones, razorpayMockMode: razorpayClient.isMockMode() });
});

export const createCaseMilestoneHandler = [
  validate({ body: createMilestoneSchema }),
  asyncHandler(async (req, res) => {
    assertCanManageBilling(req.user);
    const caseDoc = await Case.findOne({ _id: req.params.caseId, firmId: req.user.firmId }).lean();
    if (!caseDoc) throw notFound('Case not found.');

    const milestone = await FeeMilestone.create({
      firmId: req.user.firmId,
      caseId: caseDoc._id,
      title: req.body.title,
      description: req.body.description,
      amountPaise: req.body.amountPaise,
      dueAt: req.body.dueAt ? new Date(req.body.dueAt) : null,
      createdBy: req.user.id,
    });

    await recordAudit({
      firmId: req.user.firmId,
      caseId: caseDoc._id,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'MILESTONE_CREATED',
      targetType: 'FeeMilestone',
      targetId: milestone._id,
      req,
      metadata: { amountPaise: milestone.amountPaise },
    });

    res.status(201).json({ milestone });
  }),
];

router.patch(
  '/milestones/:milestoneId',
  validate({ body: updateMilestoneSchema }),
  asyncHandler(async (req, res) => {
    assertCanManageBilling(req.user);
    const milestone = await FeeMilestone.findOne({
      _id: req.params.milestoneId,
      firmId: req.user.firmId,
    });
    if (!milestone) throw notFound('Milestone not found.');
    if (milestone.status !== 'DUE') {
      throw badRequest('MILESTONE_LOCKED', 'Only DUE milestones can be edited or cancelled.');
    }

    Object.assign(milestone, {
      ...(req.body.title !== undefined ? { title: req.body.title } : {}),
      ...(req.body.description !== undefined ? { description: req.body.description } : {}),
      ...(req.body.amountPaise !== undefined ? { amountPaise: req.body.amountPaise } : {}),
      ...(req.body.dueAt !== undefined ? { dueAt: new Date(req.body.dueAt) } : {}),
      ...(req.body.status !== undefined ? { status: req.body.status } : {}),
    });
    await milestone.save();

    await recordAudit({
      firmId: req.user.firmId,
      caseId: milestone.caseId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'MILESTONE_UPDATED',
      targetType: 'FeeMilestone',
      targetId: milestone._id,
      req,
      metadata: { updatedKeys: Object.keys(req.body) },
    });

    res.json({ milestone });
  }),
);

router.post(
  '/milestones/:milestoneId/order',
  asyncHandler(async (req, res) => {
    const idempotencyKey = String(req.headers['idempotency-key'] || '').trim();
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 120) {
      throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Header "Idempotency-Key" (8–120 chars) is required.');
    }

    const milestone = await FeeMilestone.findOne({
      _id: req.params.milestoneId,
      firmId: req.user.firmId,
    });
    if (!milestone) throw notFound('Fee milestone not found.');

    const caseDoc = await Case.findOne({ _id: milestone.caseId, firmId: req.user.firmId }).lean();
    assertCanViewCaseBilling(req.user, caseDoc);

    if (milestone.status === 'PAID' || milestone.status === 'CANCELLED') {
      throw conflict(`Milestone is already ${milestone.status}.`, 'MILESTONE_NOT_PAYABLE');
    }

    // Check existing idempotency key first (safe replay on double-click / network retry)
    const existingTx = await PaymentTransaction.findOne({
      firmId: req.user.firmId,
      idempotencyKey,
    }).lean();
    if (existingTx) {
      return res.json({
        order: {
          id: existingTx.razorpayOrderId,
          amount: existingTx.amountPaise,
          currency: existingTx.currency,
          keyId: razorpayClient.publicKeyId(),
          mock: razorpayClient.isMockMode(),
        },
        replayed: true,
      });
    }

    // Amount ALWAYS comes from DB milestone — NEVER from frontend body!
    const order = await razorpayClient.createOrder({
      amountPaise: milestone.amountPaise,
      currency: milestone.currency,
      receipt: `ms_${String(milestone._id).slice(-12)}_${Date.now().toString(36)}`,
      notes: {
        firmId: req.user.firmId,
        caseId: String(milestone.caseId),
        milestoneId: String(milestone._id),
      },
    });

    const tx = await PaymentTransaction.create({
      firmId: req.user.firmId,
      caseId: milestone.caseId,
      milestoneId: milestone._id,
      initiatedBy: req.user.id,
      idempotencyKey,
      razorpayOrderId: order.id,
      amountPaise: milestone.amountPaise,
      currency: milestone.currency,
      status: 'CREATED',
    });

    if (milestone.status === 'DUE') {
      milestone.status = 'PAYMENT_PENDING';
      await milestone.save();
    }

    await recordAudit({
      firmId: req.user.firmId,
      caseId: milestone.caseId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'PAYMENT_ORDER_CREATED',
      targetType: 'PaymentTransaction',
      targetId: tx._id,
      req,
      metadata: { orderId: order.id, amountPaise: tx.amountPaise },
    });

    res.status(201).json({
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: razorpayClient.publicKeyId(),
        mock: Boolean(order.mock),
      },
      replayed: false,
    });
  }),
);

async function ensureReceiptPdf(milestoneId, firmId, requestId) {
  const milestone = await FeeMilestone.findOne({ _id: milestoneId, firmId });
  if (!milestone || milestone.status !== 'PAID') return null;
  if (milestone.receiptStorageKey) return milestone;

  const [firm, caseDoc, tx] = await Promise.all([
    Firm.findById(firmId).lean(),
    Case.findOne({ _id: milestone.caseId, firmId }).populate('clientIds', 'name').lean(),
    PaymentTransaction.findOne({ firmId, milestoneId: milestone._id, status: 'CAPTURED' }).lean(),
  ]);
  if (!firm || !caseDoc || !tx) return milestone;

  const tz = firm.defaultTimezone || 'Asia/Kolkata';
  const pdf = await javaDocClient.generateFeeReceiptPdf(
    {
      firmName: firm.name,
      firmAddress: firm.branding?.address || 'CaseVault Legal Portal',
      receiptNumber: milestone.receiptNumber,
      paidAtDisplay: formatInTimezone(milestone.paidAt || new Date(), tz),
      timezone: tz,
      caseNumber: caseDoc.caseNumber,
      caseTitle: caseDoc.title,
      clientName: caseDoc.clientIds?.[0]?.name || 'Valued Client',
      milestoneTitle: milestone.title,
      amountPaise: milestone.amountPaise,
      currency: milestone.currency,
      razorpayOrderId: tx.razorpayOrderId,
      razorpayPaymentId: tx.razorpayPaymentId || 'N/A',
    },
    { requestId },
  );

  const storageKey = generateRandomPdfKey(`receipts_${firmId}`);
  await storage.put(storageKey, pdf.pdfBuffer);
  milestone.receiptStorageKey = storageKey;
  milestone.receiptSha256Hex = pdf.sha256Hex;
  await milestone.save();
  return milestone;
}

router.get(
  '/milestones/:milestoneId/receipt',
  asyncHandler(async (req, res) => {
    const milestone = await FeeMilestone.findOne({
      _id: req.params.milestoneId,
      firmId: req.user.firmId,
    }).lean();
    if (!milestone) throw notFound('Milestone not found.');

    const caseDoc = await Case.findOne({ _id: milestone.caseId, firmId: req.user.firmId }).lean();
    assertCanViewCaseBilling(req.user, caseDoc);

    if (milestone.status !== 'PAID') {
      throw badRequest('RECEIPT_UNAVAILABLE', 'Receipt is available only after webhook-verified payment.');
    }

    const withReceipt = await ensureReceiptPdf(milestone._id, req.user.firmId, req.requestId);
    const buffer = await storage.getBuffer(withReceipt.receiptStorageKey);

    await recordAudit({
      firmId: req.user.firmId,
      caseId: milestone.caseId,
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'RECEIPT_DOWNLOADED',
      targetType: 'FeeMilestone',
      targetId: milestone._id,
      req,
      metadata: { receiptNumber: withReceipt.receiptNumber },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${withReceipt.receiptNumber}.pdf"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(buffer);
  }),
);

/**
 * RAZORPAY WEBHOOK HANDLER — MUST be mounted with express.raw({ type: 'application/json' })
 * BEFORE express.json() so HMAC-SHA256 runs against the exact raw request bytes!
 */
export const razorpayWebhookHandler = asyncHandler(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const rawBody = req.body;

  if (!Buffer.isBuffer(rawBody) || !razorpayClient.verifyWebhookSignature(rawBody, signature)) {
    throw unauthorized('Invalid Razorpay webhook signature.', 'INVALID_WEBHOOK_SIGNATURE');
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw badRequest('INVALID_WEBHOOK_PAYLOAD', 'Malformed webhook JSON.');
  }

  const eventId = String(req.headers['x-razorpay-event-id'] || event.id || sha256Hex(rawBody));
  const eventType = String(event.event || 'unknown');
  const payloadHash = sha256Hex(rawBody);
  const paymentEntity = event.payload?.payment?.entity;

  // Duplicate webhook replay protection via unique index
  const alreadyProcessed = await WebhookEvent.findOne({ provider: 'RAZORPAY', providerEventId: eventId }).lean();
  if (alreadyProcessed) {
    return res.json({ status: 'already_processed' });
  }

  if (eventType === 'payment.captured' && paymentEntity?.order_id) {
    let settledInfo = null;
    await withTransaction(async (session) => {
      await WebhookEvent.create(
        [
          {
            provider: 'RAZORPAY',
            providerEventId: eventId,
            eventType,
            signatureVerified: true,
            payloadSha256: payloadHash,
            processedAt: new Date(),
            status: 'PROCESSED',
          },
        ],
        { session },
      );

      const tx = await PaymentTransaction.findOne({
        razorpayOrderId: paymentEntity.order_id,
      }).session(session);
      if (!tx) {
        logger.warn('Webhook order not found in DB', { orderId: paymentEntity.order_id });
        return;
      }

      if (tx.status !== 'CAPTURED') {
        tx.status = 'CAPTURED';
        tx.razorpayPaymentId = paymentEntity.id;
        tx.capturedAt = new Date();
        await tx.save({ session });
      }

      const milestone = await FeeMilestone.findOne({ _id: tx.milestoneId, firmId: tx.firmId }).session(session);
      if (milestone && milestone.status !== 'PAID') {
        const year = new Date().getUTCFullYear();
        const counter = await Counter.findOneAndUpdate(
          { firmId: tx.firmId, key: `RECEIPT_${year}` },
          { $inc: { seq: 1 } },
          { upsert: true, new: true, session },
        );
        const firm = await Firm.findById(tx.firmId).select('branding').session(session).lean();
        const prefix = firm?.branding?.receiptPrefix || 'CV';
        milestone.status = 'PAID';
        milestone.paidAt = new Date();
        milestone.receiptNumber = `${prefix}-${year}-${String(counter.seq).padStart(4, '0')}`;
        await milestone.save({ session });

        const admins = await User.find({ firmId: tx.firmId, role: ROLES.FIRM_ADMIN, status: 'ACTIVE' })
          .select('_id')
          .session(session)
          .lean();
        const recipients = [...new Set([...admins.map((a) => String(a._id)), String(tx.initiatedBy)])];
        await Notification.insertMany(
          recipients.map((uid) => ({
            firmId: tx.firmId,
            userId: uid,
            type: 'PAYMENT_CAPTURED',
            title: `Payment received: ${milestone.receiptNumber}`,
            message: `${milestone.title} paid (order ${tx.razorpayOrderId}). Receipt is ready.`,
            caseId: milestone.caseId,
          })),
          { session },
        );
      }

      await recordAudit(
        {
          firmId: tx.firmId,
          caseId: tx.caseId,
          actorRole: 'WEBHOOK',
          action: 'PAYMENT_CAPTURED',
          targetType: 'PaymentTransaction',
          targetId: tx._id,
          req,
          metadata: {
            razorpayOrderId: paymentEntity.order_id,
            razorpayPaymentId: paymentEntity.id,
            amountPaise: tx.amountPaise,
          },
        },
        { session },
      );

      settledInfo = { milestoneId: tx.milestoneId, firmId: tx.firmId };
    });

    // Generate Java receipt PDF after commit (retryable on download if Java engine is busy)
    if (settledInfo) {
      ensureReceiptPdf(settledInfo.milestoneId, settledInfo.firmId, req.requestId).catch((err) => {
        logger.error('Deferred receipt PDF generation failed (will retry on download)', {
          milestoneId: String(settledInfo.milestoneId),
          error: err.message,
        });
      });
    }
    return res.json({ status: 'processed' });
  }

  if (eventType === 'payment.failed' && paymentEntity?.order_id) {
    await withTransaction(async (session) => {
      await WebhookEvent.create(
        [
          {
            provider: 'RAZORPAY',
            providerEventId: eventId,
            eventType,
            signatureVerified: true,
            payloadSha256: payloadHash,
            processedAt: new Date(),
            status: 'PROCESSED',
          },
        ],
        { session },
      );
      const tx = await PaymentTransaction.findOne({ razorpayOrderId: paymentEntity.order_id }).session(session);
      if (tx && tx.status === 'CREATED') {
        tx.status = 'FAILED';
        tx.failureReason = String(paymentEntity.error_description || 'Payment failed').slice(0, 240);
        await tx.save({ session });
        await FeeMilestone.updateOne(
          { _id: tx.milestoneId, firmId: tx.firmId, status: 'PAYMENT_PENDING' },
          { $set: { status: 'DUE' } },
          { session },
        );
        await recordAudit(
          {
            firmId: tx.firmId,
            caseId: tx.caseId,
            actorRole: 'WEBHOOK',
            action: 'PAYMENT_FAILED',
            targetType: 'PaymentTransaction',
            targetId: tx._id,
            req,
            metadata: { razorpayOrderId: paymentEntity.order_id, reason: tx.failureReason },
          },
          { session },
        );
      }
    });
    return res.json({ status: 'processed' });
  }

  await WebhookEvent.create({
    provider: 'RAZORPAY',
    providerEventId: eventId,
    eventType,
    signatureVerified: true,
    payloadSha256: payloadHash,
    processedAt: new Date(),
    status: 'IGNORED',
  });
  return res.json({ status: 'ignored' });
});

export default router;
