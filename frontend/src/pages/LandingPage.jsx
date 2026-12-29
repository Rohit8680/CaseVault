import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  FileCheck2,
  Layers,
  Lock,
  ReceiptIndianRupee,
  Scale,
  ShieldCheck,
} from 'lucide-react';

const FEATURES = [
  {
    icon: Lock,
    title: 'Strict Firm & Version Isolation',
    desc: 'Every query is scoped by firmId and role policy. Sharing v1 with a client never exposes internal draft v2.',
  },
  {
    icon: Scale,
    title: 'Conflict-of-Interest Guard',
    desc: 'Automatically checks normalized opposite-party names across your firm before a new case is opened.',
  },
  {
    icon: CalendarClock,
    title: 'Court Clash & Daily Cause List',
    desc: 'UTC-stored hearings with timezone display, overlapping advocate clash warnings, and Java-generated Cause List PDFs.',
  },
  {
    icon: Layers,
    title: 'One-Click Courtroom Brief Pack',
    desc: 'Core Java + PDFBox merges ordered case PDFs with Cover Page, exact Table of Contents, and watermarks.',
  },
  {
    icon: ShieldCheck,
    title: 'SHA-256 Document Integrity',
    desc: 'Every upload passes %PDF- magic-byte validation and SHA-256 hashing with a public zero-leak verification portal.',
  },
  {
    icon: ReceiptIndianRupee,
    title: 'Webhook-Verified Fee Milestones',
    desc: 'Razorpay orders with idempotency keys, raw-body HMAC-SHA256 verification, and instant Java PDF receipts.',
  },
];

export default function LandingPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', color: '#0f172a' }}>
      {/* Top Navigation */}
      <header className="landing-nav">
        <div className="landing-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-mark">CV</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 17, letterSpacing: '-0.02em' }}>CaseVault</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>Legal Case & Document Portal</div>
            </div>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <a href="#features" className="landing-nav-link">Features</a>
            <Link to="/verify" className="landing-nav-link">Verify PDF</Link>
            <Link to="/login" className="btn btn-secondary btn-sm">Sign In</Link>
            <Link to="/signup-firm" className="btn btn-primary btn-sm">Register Firm</Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="landing-hero">
        <div className="landing-container landing-hero-grid">
          <div>
            <span className="badge badge-blue" style={{ marginBottom: 14 }}>
              Multi-Tenant SaaS • Core Java PDF Engine • Audit-Logged
            </span>
            <h1 className="landing-h1">
              Confidential Case, Hearing & Document Control for Law Firms.
            </h1>
            <p className="landing-lead">
              Manage litigation timelines, court clash warnings, version-isolated client documents,
              overdue task escalations, and Razorpay milestone billing in one zero-leak workspace.
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 24 }}>
              <Link to="/login" className="btn btn-primary" style={{ padding: '11px 18px', fontSize: 14.5 }}>
                Sign In to Portal <ArrowRight size={16} />
              </Link>
              <Link to="/signup-firm" className="btn btn-secondary" style={{ padding: '11px 18px', fontSize: 14.5 }}>
                Register Law Firm
              </Link>
              <Link
                to="/verify"
                className="btn btn-secondary"
                style={{ padding: '11px 16px', fontSize: 14.5, borderColor: '#bfdbfe', color: '#1d4ed8' }}
              >
                <FileCheck2 size={16} /> Public PDF Verify
              </Link>
            </div>
          </div>

          <div className="card" style={{ padding: 24, borderColor: '#cbd5e1' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Built-in Privacy Boundaries
            </div>
            <h3 style={{ margin: '6px 0 14px', fontSize: 17 }}>4 Strictly Isolated Access Tiers</h3>
            <div style={{ display: 'grid', gap: 10 }}>
              <div className="landing-tier">
                <strong>Firm Admin / Senior Advocate</strong>
                <span>All firm cases, conflict overrides, draft & shared docs, billing, append-only audit log.</span>
              </div>
              <div className="landing-tier">
                <strong>Junior Advocate / Clerk</strong>
                <span>Assigned cases, hearing updates, tasks & draft uploads. Billing & delete blocked.</span>
              </div>
              <div className="landing-tier">
                <strong>Client</strong>
                <span>Own case timeline, shared document versions only, 5-min download tokens & Razorpay fees.</span>
              </div>
              <div className="landing-tier">
                <strong>Public Visitor</strong>
                <span>SHA-256 document integrity verification only — zero firm or case metadata exposed.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" style={{ padding: '56px 0' }}>
        <div className="landing-container">
          <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto 34px' }}>
            <h2 style={{ margin: 0, fontSize: 26, letterSpacing: '-0.02em' }}>
              Engineered for Legal Precision & Security
            </h2>
            <p style={{ margin: '8px 0 0', color: '#475569', fontSize: 15 }}>
              Heavy binary PDF processing runs in an isolated Core Java (PDFBox) microservice while Node.js enforces tenant policies.
            </p>
          </div>

          <div className="landing-features-grid">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="card" style={{ padding: 22 }}>
                  <div className="landing-icon-box">
                    <Icon size={20} color="#2563eb" />
                  </div>
                  <h3 style={{ margin: '12px 0 6px', fontSize: 16 }}>{f.title}</h3>
                  <p style={{ margin: 0, fontSize: 13.5, color: '#475569' }}>{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid #e2e8f0', background: '#fff', padding: '22px 0' }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 13, color: '#64748b' }}>
          <div><strong>CaseVault</strong> — Multi-Tenant Legal Case, Hearing & Document Portal</div>
          <div style={{ display: 'flex', gap: 16 }}>
            <Link to="/login">Portal Login</Link>
            <Link to="/signup-firm">Firm Onboarding</Link>
            <Link to="/verify">Verify Document Integrity</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
