# CaseVault — Security Architecture & Threat Model

## 1. Multi-Tenant & Role Isolation
Every tenant-scoped MongoDB collection starts its compound indexes with `firmId`, and every route enforces centralized authorization policies (`backend-node/src/policies/*.policy.js`) plus `firmId: req.user.firmId` query filtering.

| Capability | Firm Admin / Senior | Junior Advocate / Clerk | Client | Public |
|---|:---:|:---:|:---:|:---:|
| Firm settings, team & invites | Yes | No | No | No |
| View cases | All in firm | Assigned only | Own cases only | No |
| Create case / Conflict check / Stage update | Yes | No | No | No |
| Hearings & Clash warnings | Yes | Assigned cases | Own hearings (no `internalNotes`) | No |
| Daily Cause List PDF export | Yes | Yes | No (`403`) | No |
| Tasks & overdue escalations | All in firm | Own tasks | No (`403`) | No |
| Upload doc versions & Brief Pack | Yes | Assigned cases | No (`403`) | No |
| Toggle version `isClientVisible` | Yes | No | No (`403`) | No |
| Download doc version | Yes | Assigned cases | `isClientVisible === true` only | No |
| Fee milestones & receipts | Yes | No (`403`) | Own cases only | No |
| Audit log (`GET` only) | Yes | No (`403`) | No (`403`) | No |
| Public Verify Document Integrity | Yes | Yes | Yes | Yes (rate-limited) |

## 2. Key Threat Mitigations
- **Cross-Tenant / IDOR Access:** Queries always combine `{ _id, firmId: req.user.firmId }` and run policy checks (`canViewCase`, `assertCanDownloadVersion`).
- **Draft Document Leakage:** `DocumentVersion.isClientVisible` defaults to `false` on every new version (`v1` shared never exposes `v2`). Clients only receive versions where `isClientVisible === true`.
- **Permanent Public PDF URLs:** Files are stored under random UUID keys (`storage/local` in dev, private bucket in prod). Downloads use 5-minute single-use tokens (`GETDEL` in Redis) with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
- **Malicious / Spoofed Uploads:** Core Java Engine verifies `%PDF-` magic bytes, rejects encrypted/corrupt PDFs, caps file size (20 MB) & page count (500), and enforces worker execution timeouts (`504 PROCESSING_TIMEOUT`).
- **JWT & Refresh Token Theft:** Short-lived HS256 access token kept in React memory (`localStorage` avoided); refresh token stored in `HttpOnly` cookie, persisted as SHA-256 hash in MongoDB, rotated on every refresh, with family-wide revocation on reuse detection.
- **Payment Tampering / Replay:** Milestone amounts are read strictly from MongoDB (never frontend). `/api/v1/webhooks/razorpay` uses `express.raw()` **before** `express.json()` to verify HMAC-SHA256 via `crypto.timingSafeEqual`, backed by `WebhookEvent` unique index (`provider + providerEventId`).
- **Internal Microservice Exposure:** Core Java endpoints reject missing/bad `X-Internal-Token` using constant-time `MessageDigest.isEqual`.

## 3. Failure Recovery & Known Limitations
- **Failure Recovery:** Multi-document workflows (onboarding, version upload, payment settlement, escalation) use MongoDB Replica Set transactions. Orphaned blobs on failed uploads are deleted in `catch`; deferred receipt PDFs regenerate on download if Java was busy.
- **Audit Log Immutability Scope:** `AuditLog` blocks updates/deletes via Mongoose pre-hooks and exposes zero mutating REST routes. In production, pair with a least-privilege MongoDB user (`insert` + `find` only on `auditlogs`). Note that a DBA/root Atlas admin can still modify collections; true WORM immutability requires external log shipping (future v2).
- **SHA-256 Verification Scope:** Public verification proves byte-for-byte integrity against an uploaded CaseVault version; it is **not** a statutory digital signature (DSC/Aadhaar eSign).
- **Local Dev Redis Fallback:** `REDIS_MODE=memory` is permitted only when `NODE_ENV !== 'production'` and fails fast in production.
