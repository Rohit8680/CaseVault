import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { ROLES } from '../config/constants.js';
import {
  AuditLog,
  Case,
  Counter,
  Document,
  DocumentVersion,
  FeeMilestone,
  Firm,
  Hearing,
  Notification,
  PaymentTransaction,
  Task,
  User,
} from '../models/index.js';
import { generateRandomPdfKey, storage } from '../storage/storageAdapter.js';
import { sha256Hex } from '../utils/crypto.js';
import { normalizePartyName } from '../utils/normalize.js';

/** Minimal valid 1-page PDF generator so seed data works even if Java engine isn't running during seed. */
function makeSimplePdfBuffer(titleText) {
  const safe = String(titleText).replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 50 750 Td (${safe}) Tj ET`;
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
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

async function seedFirm(config) {
  const existing = await Firm.findOne({ slug: config.slug }).lean();
  if (existing) {
    console.log(`[seed] Firm "${config.slug}" already exists — skipping.`);
    return;
  }

  const passwordHash = await bcrypt.hash('Demo@1234', 12);
  const firm = await Firm.create({
    name: config.name,
    slug: config.slug,
    defaultTimezone: 'Asia/Kolkata',
    branding: {
      address: config.address,
      email: config.adminEmail,
      receiptPrefix: config.prefix,
    },
  });

  const [admin, junior, clientA, clientB] = await User.create([
    {
      firmId: firm._id,
      name: config.adminName,
      email: config.adminEmail,
      passwordHash,
      role: ROLES.FIRM_ADMIN,
      barCouncilId: config.barId,
    },
    {
      firmId: firm._id,
      name: config.juniorName,
      email: config.juniorEmail,
      passwordHash,
      role: ROLES.JUNIOR_ADVOCATE,
    },
    {
      firmId: firm._id,
      name: config.clientAName,
      email: config.clientAEmail,
      passwordHash,
      role: ROLES.CLIENT,
    },
    {
      firmId: firm._id,
      name: config.clientBName,
      email: config.clientBEmail,
      passwordHash,
      role: ROLES.CLIENT,
    },
  ]);

  const now = Date.now();
  const h1Start = new Date(now + 24 * 60 * 60 * 1000);
  const h1End = new Date(h1Start.getTime() + 60 * 60 * 1000);
  // Intentional overlapping hearing (30 min overlap) to showcase Court Clash Warning!
  const h2Start = new Date(h1Start.getTime() + 30 * 60 * 1000);
  const h2End = new Date(h2Start.getTime() + 60 * 60 * 1000);

  const [case1, case2] = await Case.create([
    {
      firmId: firm._id,
      caseNumber: config.case1No,
      title: config.case1Title,
      courtName: config.court1,
      courtroom: 'Courtroom 4',
      judgeName: "Hon'ble Justice Rao",
      category: 'WRIT',
      matterType: 'Commercial Writ & Interim Stay',
      applicableSections: 'Article 226, Constitution of India',
      oppositeParty: 'Apex Builders Pvt Ltd',
      oppositePartyNormalized: normalizePartyName('Apex Builders Pvt Ltd'),
      stage: 'ARGUMENTS',
      stageHistory: [
        { stage: 'FILED', changedBy: admin._id, changedAt: new Date(now - 30 * 86400_000), note: 'Petition filed' },
        { stage: 'FIRST_HEARING', changedBy: admin._id, changedAt: new Date(now - 20 * 86400_000), note: 'Notice issued' },
        { stage: 'ARGUMENTS', changedBy: admin._id, changedAt: new Date(now - 5 * 86400_000), note: 'Listed for final arguments' },
      ],
      leadAdvocateId: admin._id,
      assignedJuniorIds: [junior._id],
      clientIds: [clientA._id],
      nextHearingAt: h1Start,
      description: 'Commercial writ matter involving contract termination and interim stay.',
    },
    {
      firmId: firm._id,
      caseNumber: config.case2No,
      title: config.case2Title,
      courtName: config.court2,
      courtroom: 'Room 12',
      judgeName: 'Hon. Addl. District Judge Verma',
      category: 'CIVIL',
      matterType: 'Commercial Recovery Suit',
      applicableSections: 'CPC Order XXXVII, Indian Contract Act Sec 73',
      oppositeParty: 'Union Logistics Ltd',
      oppositePartyNormalized: normalizePartyName('Union Logistics Ltd'),
      stage: 'EVIDENCE',
      stageHistory: [
        { stage: 'FILED', changedBy: admin._id, changedAt: new Date(now - 45 * 86400_000), note: 'Plaint registered' },
        { stage: 'EVIDENCE', changedBy: admin._id, changedAt: new Date(now - 10 * 86400_000), note: 'Affidavit stage' },
      ],
      leadAdvocateId: admin._id,
      assignedJuniorIds: [], // Intentionally unassigned to junior for privacy testing
      clientIds: [clientB._id],
      nextHearingAt: h2Start,
      description: 'Civil recovery suit with documented supply invoices.',
    },
  ]);

  const [hearing1] = await Hearing.create([
    {
      firmId: firm._id,
      caseId: case1._id,
      advocateId: admin._id,
      scheduledStartAt: h1Start,
      scheduledEndAt: h1End,
      durationMinutes: 60,
      timezone: 'Asia/Kolkata',
      courtName: config.court1,
      courtroom: 'Courtroom 4',
      purpose: 'Final Arguments on Interim Stay',
      outcomeSummary: 'Matter listed high on board.',
      internalNotes: 'INTERNAL: Keep precedent compilation ready.',
      createdBy: admin._id,
    },
  ]);
  await Hearing.create([
    {
      firmId: firm._id,
      caseId: case2._id,
      advocateId: admin._id,
      scheduledStartAt: h2Start,
      scheduledEndAt: h2End,
      durationMinutes: 60,
      timezone: 'Asia/Kolkata',
      courtName: config.court2,
      courtroom: 'Room 12',
      purpose: 'Cross-examination & Evidence',
      internalNotes: 'INTERNAL: Request adjournment if clash unresolved.',
      clashWarning: {
        hasClash: true,
        conflictingHearingIds: [hearing1._id],
        acknowledgedBy: admin._id,
        reason: 'Demo seeded overlap for clash warning UI',
      },
      createdBy: admin._id,
    },
  ]);

  await Task.create([
    {
      firmId: firm._id,
      caseId: case1._id,
      title: 'Compile case law authorities binder',
      description: 'Include Supreme Court citations on interim relief.',
      assignedTo: junior._id,
      createdBy: admin._id,
      dueAt: new Date(now + 2 * 86400_000),
      priority: 'HIGH',
      status: 'IN_PROGRESS',
    },
    {
      firmId: firm._id,
      caseId: case1._id,
      title: 'File rejoinder affidavit draft',
      description: 'Overdue sample task to demonstrate escalation.',
      assignedTo: junior._id,
      createdBy: admin._id,
      dueAt: new Date(now - 2 * 86400_000),
      priority: 'URGENT',
      status: 'PENDING',
      isEscalated: true,
      escalatedAt: new Date(now - 86400_000),
      escalatedTo: admin._id,
    },
  ]);

  // Real PDF v1 (SHARED with client) + v2 (INTERNAL DRAFT — hidden from client!)
  const doc = await Document.create({
    firmId: firm._id,
    caseId: case1._id,
    title: 'Writ Petition Main Draft',
    docType: 'PLEADING',
    latestVersionNumber: 2,
    createdBy: admin._id,
  });

  const v1Buf = makeSimplePdfBuffer(`${config.name} - ${config.case1No} - Writ Petition v1 (Client Shared)`);
  const v2Buf = makeSimplePdfBuffer(`${config.name} - ${config.case1No} - Writ Petition v2 (INTERNAL DRAFT)`);
  const v1Key = generateRandomPdfKey(`firm_${firm._id}`);
  const v2Key = generateRandomPdfKey(`firm_${firm._id}`);
  await storage.put(v1Key, v1Buf);
  await storage.put(v2Key, v2Buf);

  await DocumentVersion.create([
    {
      firmId: firm._id,
      caseId: case1._id,
      documentId: doc._id,
      versionNumber: 1,
      originalFileName: 'Writ_Petition_v1_Filed.pdf',
      storageKey: v1Key,
      storageProvider: 'LOCAL',
      sizeBytes: v1Buf.length,
      pageCount: 1,
      sha256Hex: sha256Hex(v1Buf),
      isClientVisible: true,
      visibilityChangedBy: admin._id,
      visibilityChangedAt: new Date(),
      uploadNote: 'Initial filed version shared with client.',
      uploadedBy: admin._id,
    },
    {
      firmId: firm._id,
      caseId: case1._id,
      documentId: doc._id,
      versionNumber: 2,
      originalFileName: 'Writ_Petition_v2_Internal_Notes.pdf',
      storageKey: v2Key,
      storageProvider: 'LOCAL',
      sizeBytes: v2Buf.length,
      pageCount: 1,
      sha256Hex: sha256Hex(v2Buf),
      isClientVisible: false, // STRICTLY hidden from client!
      uploadNote: 'Internal advocate draft with strategy notes.',
      uploadedBy: junior._id,
    },
  ]);

  const paidMs = await FeeMilestone.create({
    firmId: firm._id,
    caseId: case1._id,
    title: 'Initial Filing & Drafting Fee',
    description: 'Retainer & drafting of writ petition.',
    amountPaise: 2500000, // INR 25,000.00
    status: 'PAID',
    paidAt: new Date(now - 15 * 86400_000),
    receiptNumber: `${config.prefix}-2026-0001`,
    createdBy: admin._id,
  });
  await Counter.create({ firmId: firm._id, key: 'RECEIPT_2026', seq: 1 });
  await PaymentTransaction.create({
    firmId: firm._id,
    caseId: case1._id,
    milestoneId: paidMs._id,
    initiatedBy: clientA._id,
    idempotencyKey: `seed_idem_${config.slug}_1`,
    razorpayOrderId: `order_seed_${config.slug}_1`,
    razorpayPaymentId: `pay_seed_${config.slug}_1`,
    amountPaise: 2500000,
    status: 'CAPTURED',
    capturedAt: new Date(now - 15 * 86400_000),
  });

  await FeeMilestone.create({
    firmId: firm._id,
    caseId: case1._id,
    title: 'Final Arguments Appearance Fee',
    description: 'Senior counsel appearance before Division Bench.',
    amountPaise: 1500000, // INR 15,000.00
    dueAt: new Date(now + 7 * 86400_000),
    status: 'DUE',
    createdBy: admin._id,
  });

  await Notification.create({
    firmId: firm._id,
    userId: admin._id,
    type: 'TASK_ESCALATED',
    title: 'Overdue task escalated',
    message: `Rejoinder affidavit draft on ${case1.caseNumber} missed deadline.`,
    caseId: case1._id,
  });

  await AuditLog.create({
    firmId: firm._id,
    caseId: case1._id,
    actorId: admin._id,
    actorRole: ROLES.FIRM_ADMIN,
    action: 'CASE_CREATED',
    targetType: 'Case',
    targetId: String(case1._id),
    metadata: { seeded: true, caseNumber: case1.caseNumber },
    occurredAt: new Date(),
  });

  console.log(`[seed] Seeded firm "${config.name}" (slug: ${config.slug})`);
}

async function run() {
  await connectDb(env.MONGO_URI);
  await seedFirm({
    name: 'Mehta & Associates',
    slug: 'mehta-associates',
    prefix: 'MA',
    address: '12 Barakhamba Road, Connaught Place, New Delhi',
    barId: 'D/1422/2012',
    adminName: 'Adv. Rohan Mehta',
    adminEmail: 'rohan@mehtalaw.in',
    juniorName: 'Adv. Priya Sharma',
    juniorEmail: 'priya@mehtalaw.in',
    clientAName: 'Vikram Patel (ABC Corp)',
    clientAEmail: 'vikram@abccorp.in',
    clientBName: 'Sneha Kulkarni',
    clientBEmail: 'sneha@clientmail.in',
    case1No: 'WP(C) 1423/2026',
    case1Title: 'ABC Corp vs State & Apex Builders',
    case2No: 'CS(COMM) 88/2026',
    case2Title: 'Kulkarni Enterprises vs Union Logistics',
    court1: 'Delhi High Court',
    court2: 'Patiala House Commercial Court',
  });

  await seedFirm({
    name: 'Verma Legal Chambers',
    slug: 'verma-chambers',
    prefix: 'VL',
    address: '44 Flora Fountain, Fort, Mumbai',
    barId: 'MH/2910/2014',
    adminName: 'Adv. Ananya Verma',
    adminEmail: 'ananya@vermachambers.in',
    juniorName: 'Adv. Kabir Joshi',
    juniorEmail: 'kabir@vermachambers.in',
    clientAName: 'Siddharth Rao (NovaTech)',
    clientAEmail: 'sid@novatech.in',
    clientBName: 'Neha Deshmukh',
    clientBEmail: 'neha@deshmukh.in',
    case1No: 'WP 512/2026',
    case1Title: 'NovaTech vs Municipal Authority',
    case2No: 'SUIT 204/2026',
    case2Title: 'Deshmukh Holdings vs Union Logistics',
    court1: 'Bombay High Court',
    court2: 'City Civil Court Mumbai',
  });

  console.log('\n[seed] Demo Logins (Password for all: Demo@1234):');
  console.log('  Firm 1 slug: mehta-associates');
  console.log('    ADMIN  : rohan@mehtalaw.in');
  console.log('    JUNIOR : priya@mehtalaw.in');
  console.log('    CLIENT1: vikram@abccorp.in');
  console.log('    CLIENT2: sneha@clientmail.in');
  console.log('  Firm 2 slug: verma-chambers');
  console.log('    ADMIN  : ananya@vermachambers.in');
  console.log('    JUNIOR : kabir@vermachambers.in');
  console.log('    CLIENT1: sid@novatech.in');

  await disconnectDb();
}

run().catch(async (err) => {
  console.error('[seed] Failed:', err);
  await disconnectDb();
  process.exit(1);
});
