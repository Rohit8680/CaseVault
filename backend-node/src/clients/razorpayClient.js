import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { env } from '../config/env.js';
import { hmacSha256Hex, timingSafeEqualHexOrString } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

let rzpInstance = null;
const isConfigured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

if (isConfigured) {
  rzpInstance = new Razorpay({
    key_id: env.RAZORPAY_KEY_ID,
    key_secret: env.RAZORPAY_KEY_SECRET,
  });
}

export const razorpayClient = {
  isMockMode: () => !isConfigured && env.NODE_ENV !== 'production',
  publicKeyId: () => env.RAZORPAY_KEY_ID || 'rzp_test_local_mock',

  async createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
    if (rzpInstance) {
      return rzpInstance.orders.create({
        amount: amountPaise,
        currency,
        receipt,
        notes,
      });
    }
    if (env.NODE_ENV === 'production') {
      throw new Error('Razorpay credentials are missing in production.');
    }
    logger.warn('Razorpay credentials missing — creating local mock order (dev/test only).');
    return {
      id: `order_mock_${crypto.randomBytes(8).toString('hex')}`,
      amount: amountPaise,
      currency,
      receipt,
      status: 'created',
      mock: true,
    };
  },

  /**
   * Verifies Razorpay HMAC-SHA256 webhook signature on the RAW request body Buffer.
   * NEVER verify against re-stringified JSON!
   */
  verifyWebhookSignature(rawBodyBuffer, signatureHeader) {
    if (!Buffer.isBuffer(rawBodyBuffer) || !signatureHeader) {
      return false;
    }
    const expected = hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, rawBodyBuffer);
    return timingSafeEqualHexOrString(expected, String(signatureHeader).trim());
  },
};
