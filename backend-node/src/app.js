import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './modules/auth/auth.routes.js';
import firmRoutes from './modules/firms/firms.routes.js';
import caseRoutes from './modules/cases/cases.routes.js';
import hearingRoutes, { createCaseHearingHandler } from './modules/hearings/hearings.routes.js';
import taskRoutes, { createCaseTaskHandler } from './modules/tasks/tasks.routes.js';
import documentRoutes, {
  buildBriefPackHandler,
  createCaseDocumentHandler,
  listCaseDocumentsHandler,
} from './modules/documents/documents.routes.js';
import verifyRoutes from './modules/verify/verify.routes.js';
import billingRoutes, {
  createCaseMilestoneHandler,
  listCaseMilestonesHandler,
  razorpayWebhookHandler,
} from './modules/billing/billing.routes.js';
import { dashboardRouter, notificationsRouter } from './modules/notifications/notifications.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import { authenticate } from './middleware/authenticate.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin(origin, callback) {
        // Allow server-to-server / curl / tests with no Origin header
        if (!origin || env.ALLOWED_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
      exposedHeaders: ['X-SHA256-Hex', 'X-Page-Count', 'X-Request-Id'],
    }),
  );
  app.use(cookieParser());

  // CRITICAL: Mount Razorpay webhook with express.raw() BEFORE express.json()
  // so HMAC-SHA256 signature verification checks the exact raw body bytes!
  app.post(
    '/api/v1/webhooks/razorpay',
    express.raw({ type: 'application/json', limit: '1mb' }),
    razorpayWebhookHandler,
  );

  // Standard JSON parser for all remaining routes
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'casevault-backend-node' });
  });

  // Public verification route (no login)
  app.use('/api/v1/verify', verifyRoutes);

  // Core authenticated REST modules
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/firm', firmRoutes);
  app.use('/api/v1/cases', caseRoutes);

  // Nested case-scoped routes
  app.post('/api/v1/cases/:caseId/hearings', authenticate, ...createCaseHearingHandler);
  app.post('/api/v1/cases/:caseId/tasks', authenticate, ...createCaseTaskHandler);
  app.get('/api/v1/cases/:caseId/documents', authenticate, listCaseDocumentsHandler);
  app.post('/api/v1/cases/:caseId/documents', authenticate, ...createCaseDocumentHandler);
  app.post('/api/v1/cases/:caseId/brief-pack', authenticate, ...buildBriefPackHandler);
  app.get('/api/v1/cases/:caseId/milestones', authenticate, listCaseMilestonesHandler);
  app.post('/api/v1/cases/:caseId/milestones', authenticate, ...createCaseMilestoneHandler);

  app.use('/api/v1/hearings', hearingRoutes);
  app.use('/api/v1/tasks', taskRoutes);
  app.use('/api/v1/documents', documentRoutes);
  app.use('/api/v1/billing', billingRoutes);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/audit-logs', auditRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
