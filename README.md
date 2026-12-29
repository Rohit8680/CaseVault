# CaseVault — Multi-Tenant Legal Case, Hearing & Document Portal

Production-grade SaaS platform for independent law firms to manage cases, court hearings, deadlines, confidential document versions, client updates, and Razorpay milestone billing with strict firm-level and case-level privacy isolation.

## Architecture

```text
React.js (Vite) ──▶ Node.js + Express REST API ──▶ MongoDB Atlas (Replica Set, Txns)
                          │        │        │
                          │        │        └──▶ Redis (5-min DL tokens, rate limits, locks)
                          │        └───────────▶ Private Storage (random UUID keys)
                          └────────────────────▶ Core Java PDF & Hash Engine (HttpServer + PDFBox)
```

- **Frontend:** `frontend/` (React 18, Vite, React Router, Axios)
- **Main Backend:** `backend-node/` (Node.js 22, Express, Mongoose, Zod, `bcryptjs`, `jsonwebtoken`, `node-cron`)
- **Core Java Document Engine:** `java-doc-engine/` (Java 17+, Maven, `com.sun.net.httpserver.HttpServer`, Apache PDFBox 3.0.3 — **no Spring Boot**)

---

## Quick Start (Local Development)

### Option A: Docker Compose (Recommended when Docker is installed)
```bash
cp .env.example .env
docker compose up --build
```
Then run frontend:
```bash
cd frontend && npm install && npm run dev
```

### Option B: Run Locally Without Docker (Windows / Local MongoDB + Java + Node)
1. **Start MongoDB as a Replica Set (`rs0`)** (required for transactions):
   ```powershell
   mongod --dbpath C:\data\casevault_rs --port 27017 --replSet rs0
   # First time only (in mongosh): rs.initiate()
   ```
2. **Build & Start Core Java PDF Engine:**
   ```powershell
   cd java-doc-engine
   mvn -B clean package
   $env:INTERNAL_SERVICE_TOKEN = "dev-only-change-me-32-byte-secret-hex"
   $env:JAVA_DOC_ENGINE_PORT = "8081"
   java -jar target\java-doc-engine-1.0.0.jar
   ```
3. **Configure, Seed & Start Node.js API:**
   ```powershell
   cd backend-node
   copy .env.example .env
   npm install
   npm run seed
   npm run dev
   ```
4. **Start React Frontend:**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
   Open `http://localhost:5173`.

---

## Seeded Demo Logins (Password: `Demo@1234`)

| Firm Workspace Slug | Role | Email |
|---|---|---|
| `mehta-associates` | Firm Admin / Senior | `rohan@mehtalaw.in` |
| `mehta-associates` | Junior Advocate | `priya@mehtalaw.in` |
| `mehta-associates` | Client | `vikram@abccorp.in` |
| `verma-chambers` | Firm Admin / Senior | `ananya@vermachambers.in` |
| `verma-chambers` | Junior Advocate | `kabir@vermachambers.in` |
| `verma-chambers` | Client | `sid@novatech.in` |

Public Document Integrity Verification (no login): `http://localhost:5173/verify`

---

## Automated Tests

- **Core Java Engine (8 JUnit tests):**
  `cd java-doc-engine && mvn test`
- **Node.js Backend + Mongo Replica Set + Real Java Engine Integration (6 suites):**
  `cd backend-node && npm test` *(requires `mongod --replSet rs0` on `27018` and `java-doc-engine` on `18081`, or set `TEST_MONGO_URI` / `JAVA_DOC_ENGINE_URL`)*
- **Frontend Production Build:**
  `cd frontend && npm run build`
