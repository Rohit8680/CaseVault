import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.REDIS_MODE = 'memory';
process.env.JWT_ACCESS_SECRET = 'test-jwt-secret-at-least-32-chars-long!!';
process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-service-token-32-chars!';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test-razorpay-webhook-secret-32-chars!';
process.env.JAVA_DOC_ENGINE_URL = process.env.JAVA_DOC_ENGINE_URL || 'http://127.0.0.1:18081';
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27018/casevault_test?replicaSet=rs0';

const { connectDb, disconnectDb } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { AuditLog } = await import('../src/models/AuditLog.js');
const { hmacSha256Hex } = await import('../src/utils/crypto.js');
const { closeRedis } = await import('../src/config/redis.js');

function makeValidPdf(label = 'CaseVault Test PDF') {
  const stream = `BT /F1 12 Tf 50 750 Td (${label}) Tj ET`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += o + '\n';
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('CaseVault Backend Security & Integration Suite', () => {
  let app;
  let firmA = {};
  let firmB = {};
  let caseA1Id;
  let docId;
  let v1Id;
  let v2Id;
  let milestoneId;
  let orderId;
  let v1Buffer;
  let v2Buffer;

  before(async () => {
    await connectDb(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();
    app = createApp();
  });

  after(async () => {
    await closeRedis();
    await disconnectDb();
  });

  it('onboards two independent law firms and rotates refresh tokens', async () => {
    const resA = await request(app).post('/api/v1/auth/signup-firm').send({
      firmName: 'Alpha Law Firm',
      firmSlug: 'alpha-law',
      adminName: 'Admin Alpha',
      email: 'admin@alpha.test',
      password: 'Password@123',
    });
    assert.equal(resA.status, 201);
    assert.ok(resA.body.accessToken);
    firmA.token = resA.body.accessToken;
    firmA.cookie = resA.headers['set-cookie'];

    const resB = await request(app).post('/api/v1/auth/signup-firm').send({
      firmName: 'Beta Law Firm',
      firmSlug: 'beta-law',
      adminName: 'Admin Beta',
      email: 'admin@beta.test',
      password: 'Password@123',
    });
    assert.equal(resB.status, 201);
    firmB.token = resB.body.accessToken;

    // Rotate Firm A refresh token once — and prove reuse of old cookie fails with TOKEN_REUSE_DETECTED!
    const rotated = await request(app).post('/api/v1/auth/refresh').set('Cookie', firmA.cookie);
    assert.equal(rotated.status, 200);
    assert.ok(rotated.body.accessToken);

    const replayOld = await request(app).post('/api/v1/auth/refresh').set('Cookie', firmA.cookie);
    assert.equal(replayOld.status, 401);
    assert.equal(replayOld.body.error.code, 'TOKEN_REUSE_DETECTED');
  });

  it('creates case, blocks conflict-of-interest without override, and enforces cross-firm isolation', async () => {
    const createRes = await request(app)
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({
        caseNumber: 'WP 101/2026',
        title: 'Alpha vs MegaCorp',
        courtName: 'High Court',
        category: 'CORPORATE',
        oppositeParty: 'MegaCorp Pvt Ltd',
      });
    assert.equal(createRes.status, 201);
    caseA1Id = createRes.body.case._id;

    // Normalized conflict check blocks duplicate opposite party in same firm
    const conflictRes = await request(app)
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({
        caseNumber: 'WP 102/2026',
        title: 'Second vs MegaCorp',
        courtName: 'High Court',
        category: 'CIVIL',
        oppositeParty: 'megacorp private limited',
      });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.body.error.code, 'CONFLICT_OF_INTEREST');

    // Firm B MUST NOT access Firm A's case!
    const crossTenant = await request(app)
      .get(`/api/v1/cases/${caseA1Id}`)
      .set('Authorization', `Bearer ${firmB.token}`);
    assert.equal(crossTenant.status, 404);
  });

  it('invites client and junior, enforces version-level visibility and single-use download token', async () => {
    // Invite client & assign to caseA1
    const invClient = await request(app)
      .post('/api/v1/firm/invites')
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ email: 'client@alpha.test', role: 'CLIENT', caseIds: [caseA1Id] });
    assert.equal(invClient.status, 201);

    const accClient = await request(app).post('/api/v1/auth/invites/accept').send({
      token: invClient.body.devInviteToken,
      name: 'Client One',
      password: 'Password@123',
    });
    assert.equal(accClient.status, 201);
    firmA.clientToken = accClient.body.accessToken;

    // Invite junior WITHOUT case assignment
    const invJr = await request(app)
      .post('/api/v1/firm/invites')
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ email: 'jr@alpha.test', role: 'JUNIOR_ADVOCATE', caseIds: [] });
    const accJr = await request(app).post('/api/v1/auth/invites/accept').send({
      token: invJr.body.devInviteToken,
      name: 'Junior One',
      password: 'Password@123',
    });
    assert.equal(accJr.status, 201);
    firmA.juniorToken = accJr.body.accessToken;

    // Client CAN view own assigned case detail (even with populated clientIds!)
    const clientCaseDetail = await request(app)
      .get(`/api/v1/cases/${caseA1Id}`)
      .set('Authorization', `Bearer ${firmA.clientToken}`);
    assert.equal(clientCaseDetail.status, 200);
    assert.equal(clientCaseDetail.body.case.caseNumber, 'WP 101/2026');

    // Junior cannot view unassigned case, billing, or audit logs
    assert.equal(
      (await request(app).get(`/api/v1/cases/${caseA1Id}`).set('Authorization', `Bearer ${firmA.juniorToken}`)).status,
      403,
    );
    assert.equal(
      (await request(app).get(`/api/v1/cases/${caseA1Id}/milestones`).set('Authorization', `Bearer ${firmA.juniorToken}`)).status,
      403,
    );
    assert.equal(
      (await request(app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${firmA.juniorToken}`)).status,
      403,
    );

    // Upload v1 via real Core Java Engine (defaults to isClientVisible: false)
    v1Buffer = makeValidPdf('Petition v1');
    const up1 = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/documents`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .field('title', 'Main Petition')
      .field('docType', 'PLEADING')
      .attach('file', v1Buffer, 'petition_v1.pdf');
    assert.equal(up1.status, 201);
    docId = up1.body.document._id;
    v1Id = up1.body.version._id;
    assert.equal(up1.body.version.isClientVisible, false);

    // Reject fake non-PDF via Core Java magic-byte validation!
    const fakeUp = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/documents`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .field('title', 'Fake File')
      .field('docType', 'OTHER')
      .attach('file', Buffer.from('NOT_A_PDF_EXE'), 'fake.pdf');
    assert.equal(fakeUp.status, 400);
    assert.equal(fakeUp.body.error.code, 'INVALID_PDF_SIGNATURE');

    // Share ONLY v1 with client
    const shareV1 = await request(app)
      .patch(`/api/v1/documents/${docId}/versions/${v1Id}/visibility`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ isClientVisible: true });
    assert.equal(shareV1.status, 200);

    // Upload v2 (internal draft — MUST stay hidden even though v1 is shared!)
    v2Buffer = makeValidPdf('Petition v2 INTERNAL DRAFT');
    const up2 = await request(app)
      .post(`/api/v1/documents/${docId}/versions`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .field('uploadNote', 'Internal draft')
      .attach('file', v2Buffer, 'petition_v2_draft.pdf');
    assert.equal(up2.status, 201);
    v2Id = up2.body.version._id;
    assert.equal(up2.body.version.isClientVisible, false);

    // Client listing sees ONLY v1 (never v2!)
    const clientDocs = await request(app)
      .get(`/api/v1/cases/${caseA1Id}/documents`)
      .set('Authorization', `Bearer ${firmA.clientToken}`);
    assert.equal(clientDocs.status, 200);
    assert.equal(clientDocs.body.documents[0].versions.length, 1);
    assert.equal(clientDocs.body.documents[0].versions[0].versionNumber, 1);

    // Client requesting download token for v2 MUST get 403!
    const v2Denied = await request(app)
      .post(`/api/v1/documents/${docId}/versions/${v2Id}/download-token`)
      .set('Authorization', `Bearer ${firmA.clientToken}`);
    assert.equal(v2Denied.status, 403);

    // Client requesting download token for v1 succeeds — and token is SINGLE-USE (2nd use fails!)
    const v1Tok = await request(app)
      .post(`/api/v1/documents/${docId}/versions/${v1Id}/download-token`)
      .set('Authorization', `Bearer ${firmA.clientToken}`);
    assert.equal(v1Tok.status, 200);
    const dl1 = await request(app).get(v1Tok.body.downloadUrl);
    assert.equal(dl1.status, 200);
    assert.equal(dl1.headers['content-type'], 'application/pdf');
    const dl2 = await request(app).get(v1Tok.body.downloadUrl);
    assert.equal(dl2.status, 401);

    // Public Verify matches exact SHA-256 WITHOUT leaking firm/case/client info
    const verOk = await request(app)
      .post('/api/v1/verify/document-integrity')
      .attach('file', v1Buffer, 'unknown.pdf');
    assert.equal(verOk.status, 200);
    assert.equal(verOk.body.status, 'INTEGRITY_VERIFIED');
    assert.ok(verOk.body.earliestUploadedAt);
    assert.equal(verOk.body.firmId, undefined);
    assert.equal(verOk.body.caseId, undefined);

    const verBad = await request(app)
      .post('/api/v1/verify/document-integrity')
      .attach('file', makeValidPdf('Tampered bytes'), 'tampered.pdf');
    assert.equal(verBad.status, 200);
    assert.equal(verBad.body.status, 'NOT_FOUND_OR_MODIFIED');

    // Admin builds Courtroom Brief Pack via real Core Java Engine
    const packRes = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/brief-pack`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ versionIds: [v1Id, v2Id] });
    assert.equal(packRes.status, 200);
    assert.equal(packRes.headers['x-page-count'], '4'); // Cover + TOC + 1 + 1
  });

  it('detects court clashes and exports Daily Cause List PDF via Java', async () => {
    const start1 = new Date(Date.now() + 3600_000 * 10).toISOString();
    const h1 = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/hearings`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ scheduledStartAt: start1, durationMinutes: 60, purpose: 'Hearing 1' });
    assert.equal(h1.status, 201);
    assert.equal(h1.body.clashes.length, 0);

    const startOverlap = new Date(new Date(start1).getTime() + 30 * 60_000).toISOString();
    const h2 = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/hearings`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ scheduledStartAt: startOverlap, durationMinutes: 60, purpose: 'Overlapping Hearing' });
    assert.equal(h2.status, 201);
    assert.equal(h2.body.clashes.length, 1);

    const dateStr = new Date(start1).toISOString().slice(0, 10);
    const pdfRes = await request(app)
      .get(`/api/v1/hearings/cause-list/pdf?date=${dateStr}&timezone=UTC`)
      .set('Authorization', `Bearer ${firmA.token}`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
  });

  it('verifies Razorpay webhook HMAC-SHA256 on raw body, prevents replay, and serves Java receipt PDF', async () => {
    const msRes = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/milestones`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ title: 'Appearance Fee', amountPaise: 1500000 });
    assert.equal(msRes.status, 201);
    milestoneId = msRes.body.milestone._id;

    // Creating a second DUE milestone (no receiptNumber yet) must NOT collide on (firmId, receiptNumber)
    const ms2Res = await request(app)
      .post(`/api/v1/cases/${caseA1Id}/milestones`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ title: 'Remaining Fee', amountPaise: 2500000 });
    assert.equal(ms2Res.status, 201);

    // Idempotent order creation (same key returns same order ID)
    const idemKey = crypto.randomUUID();
    const ord1 = await request(app)
      .post(`/api/v1/billing/milestones/${milestoneId}/order`)
      .set('Authorization', `Bearer ${firmA.clientToken}`)
      .set('Idempotency-Key', idemKey);
    assert.equal(ord1.status, 201);
    orderId = ord1.body.order.id;

    const ord2 = await request(app)
      .post(`/api/v1/billing/milestones/${milestoneId}/order`)
      .set('Authorization', `Bearer ${firmA.clientToken}`)
      .set('Idempotency-Key', idemKey);
    assert.equal(ord2.status, 200);
    assert.equal(ord2.body.replayed, true);
    assert.equal(ord2.body.order.id, orderId);

    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_test_999', order_id: orderId } } },
    });

    // Invalid signature -> 401
    const badSig = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'deadbeef')
      .set('x-razorpay-event-id', 'evt_bad_1')
      .send(payload);
    assert.equal(badSig.status, 401);

    // Valid raw-body signature -> 200
    const goodSig = hmacSha256Hex(process.env.RAZORPAY_WEBHOOK_SECRET, payload);
    const okHook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', goodSig)
      .set('x-razorpay-event-id', 'evt_ok_1')
      .send(payload);
    assert.equal(okHook.status, 200);
    assert.equal(okHook.body.status, 'processed');

    // Duplicate replay -> already_processed
    const replayHook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', goodSig)
      .set('x-razorpay-event-id', 'evt_ok_1')
      .send(payload);
    assert.equal(replayHook.status, 200);
    assert.equal(replayHook.body.status, 'already_processed');

    // Receipt PDF download works for client
    const rcpt = await request(app)
      .get(`/api/v1/billing/milestones/${milestoneId}/receipt`)
      .set('Authorization', `Bearer ${firmA.clientToken}`);
    assert.equal(rcpt.status, 200);
    assert.equal(rcpt.headers['content-type'], 'application/pdf');
  });

  it('enforces append-only AuditLog at Mongoose layer', async () => {
    await assert.rejects(() => AuditLog.updateOne({}, { $set: { action: 'CASE_CREATED' } }), /append-only/);
    await assert.rejects(() => AuditLog.deleteMany({}), /append-only/);
    const logs = await request(app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${firmA.token}`);
    assert.equal(logs.status, 200);
    assert.ok(logs.body.logs.length > 5);
  });

  it('requires Firm Admin approval before self-registered client can login and access assigned case', async () => {
    const reg = await request(app).post('/api/v1/auth/signup-client').send({
      firmSlug: 'alpha-law',
      name: 'Self Signup Client',
      email: 'selfclient@alpha.test',
      password: 'Password@123',
      signupNote: 'WP 101/2026',
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.pendingApproval, true);

    // Login MUST be blocked while PENDING_APPROVAL!
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      firmSlug: 'alpha-law',
      email: 'selfclient@alpha.test',
      password: 'Password@123',
    });
    assert.equal(blockedLogin.status, 401);
    assert.equal(blockedLogin.body.error.code, 'PENDING_APPROVAL');

    // Admin sees pending client and approves with caseA1Id
    const teamRes = await request(app).get('/api/v1/firm/team').set('Authorization', `Bearer ${firmA.token}`);
    const pending = teamRes.body.pendingClients.find((p) => p.email === 'selfclient@alpha.test');
    assert.ok(pending);

    const appRes = await request(app)
      .post(`/api/v1/firm/pending-clients/${pending._id}/approve`)
      .set('Authorization', `Bearer ${firmA.token}`)
      .send({ caseIds: [caseA1Id] });
    assert.equal(appRes.status, 200);

    // Now client can login and view caseA1Id!
    const okLogin = await request(app).post('/api/v1/auth/login').send({
      firmSlug: 'alpha-law',
      email: 'selfclient@alpha.test',
      password: 'Password@123',
    });
    assert.equal(okLogin.status, 200);
    const caseRes = await request(app)
      .get(`/api/v1/cases/${caseA1Id}`)
      .set('Authorization', `Bearer ${okLogin.body.accessToken}`);
    assert.equal(caseRes.status, 200);
  });
});
