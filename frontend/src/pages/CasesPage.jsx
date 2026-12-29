import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatCategory, formatDateTime } from '../utils/format.js';

const CATEGORIES = ['CIVIL', 'CRIMINAL', 'CORPORATE', 'FAMILY', 'WRIT', 'TAX', 'ARBITRATION', 'OTHER'];
const MATTER_PRESETS = [
  'Murder / Culpable Homicide',
  'Divorce / Matrimonial',
  'Bail / Anticipatory Bail',
  'Cheque Bounce (NI Act Sec 138)',
  'Property / Land Dispute',
  'Commercial Recovery Suit',
  'Writ Petition',
  'Domestic Violence / Maintenance',
  'Fraud / Economic Offence',
  'Consumer Dispute',
];

export default function CasesPage() {
  const { user } = useAuth();
  const tz = user?.firm?.defaultTimezone || 'Asia/Kolkata';
  const isAdmin = user?.role === 'FIRM_ADMIN';

  const [cases, setCases] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [form, setForm] = useState({
    caseNumber: '',
    title: '',
    courtName: '',
    courtroom: '',
    judgeName: '',
    category: 'CIVIL',
    matterType: '',
    applicableSections: '',
    oppositeParty: '',
    description: '',
    conflictOverrideReason: '',
  });
  const [conflictMatches, setConflictMatches] = useState([]);
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadCases = async (search = q) => {
    setLoading(true);
    try {
      const { data } = await api.get('/cases', { params: search ? { q: search } : {} });
      setCases(data.cases || []);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCases('');
  }, []);

  const runConflictCheck = async (oppositeParty) => {
    if (!oppositeParty || oppositeParty.trim().length < 2) {
      setConflictMatches([]);
      return;
    }
    try {
      const { data } = await api.post('/cases/conflict-check', { oppositeParty });
      setConflictMatches(data.matches || []);
    } catch {
      // ignore blur check errors
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreateError('');
    setBusy(true);
    try {
      await api.post('/cases', form);
      setShowCreate(false);
      setForm({
        caseNumber: '',
        title: '',
        courtName: '',
        courtroom: '',
        judgeName: '',
        category: 'CIVIL',
        matterType: '',
        applicableSections: '',
        oppositeParty: '',
        description: '',
        conflictOverrideReason: '',
      });
      setConflictMatches([]);
      loadCases();
    } catch (err) {
      if (err?.response?.data?.error?.code === 'CONFLICT_OF_INTEREST') {
        setConflictMatches(err.response.data.error.details?.matches || []);
      }
      setCreateError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Cases</h1>
          <p className="page-subtitle">Tenant-isolated matters scoped to your role</p>
        </div>
        {isAdmin && (
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} /> New Case
          </button>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 14 }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadCases(q);
          }}
          style={{ display: 'flex', gap: 10 }}
        >
          <input
            className="input"
            placeholder="Search by Case No., Title, Matter (e.g. Murder, Divorce), Opposite Party, or Court..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="btn btn-secondary" type="submit">
            <Search size={15} /> Search
          </button>
        </form>
      </div>

      {error && <div className="alert alert-red">{error}</div>}

      <div className="card">
        {loading ? (
          <div style={{ color: '#64748b' }}>Loading cases...</div>
        ) : cases.length === 0 ? (
          <div style={{ color: '#64748b' }}>No cases found.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Case No.</th>
                  <th>Title & Opposite Party</th>
                  <th>Court</th>
                  <th>Stage</th>
                  <th>Next Hearing ({tz})</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c._id}>
                    <td>
                      <Link to={`/cases/${c._id}`} style={{ fontWeight: 700 }}>
                        {c.caseNumber}
                      </Link>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                        <span className="badge badge-slate">{formatCategory(c.category)}</span>
                        {c.matterType && <span className="badge badge-blue">{c.matterType}</span>}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{c.title}</div>
                      <div style={{ fontSize: 12.5, color: '#64748b' }}>vs. {c.oppositeParty}</div>
                      {c.applicableSections && (
                        <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                          Sections: {c.applicableSections}
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{c.courtName}</div>
                      {c.courtroom && <div style={{ fontSize: 12, color: '#64748b' }}>{c.courtroom}</div>}
                    </td>
                    <td>
                      <span className="badge badge-blue">{c.stage}</span>
                    </td>
                    <td>{formatDateTime(c.nextHearingAt, tz)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Open New Case</h2>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowCreate(false)}>
                Close
              </button>
            </div>

            {createError && <div className="alert alert-red">{createError}</div>}

            {conflictMatches.length > 0 && (
              <div className="alert alert-amber" style={{ flexDirection: 'column' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                  <AlertTriangle size={17} /> Conflict-of-Interest Warning (Same Firm)
                </div>
                <div>
                  Existing case(s) with opposite party &ldquo;{form.oppositeParty}&rdquo;:
                  <ul style={{ margin: '6px 0 0 18px' }}>
                    {conflictMatches.map((m) => (
                      <li key={m._id}>
                        {m.caseNumber} — {m.title} ({m.stage})
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <form onSubmit={handleCreate} style={{ display: 'grid', gap: 12 }}>
              <div className="form-grid">
                <div className="field">
                  <label>Case Number</label>
                  <input className="input" value={form.caseNumber} onChange={(e) => setForm({ ...form, caseNumber: e.target.value })} placeholder="WP(C) 1500/2026" required />
                </div>
                <div className="field">
                  <label>Category</label>
                  <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{formatCategory(cat)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label>Case Title</label>
                <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. State vs Ramesh Kumar" required />
              </div>

              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  padding: 14,
                  display: 'grid',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  What This Case Is About (Matter & Legal Details)
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label>Case Matter / Nature (e.g. Murder, Divorce, Bail)</label>
                    <input
                      className="input"
                      list="matter-presets"
                      value={form.matterType}
                      onChange={(e) => setForm({ ...form, matterType: e.target.value })}
                      placeholder="Select or type matter (e.g. Murder Trial)"
                      required
                    />
                    <datalist id="matter-presets">
                      {MATTER_PRESETS.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field">
                    <label>Applicable Acts / Sections</label>
                    <input
                      className="input"
                      value={form.applicableSections}
                      onChange={(e) => setForm({ ...form, applicableSections: e.target.value })}
                      placeholder="e.g. BNS Sec 103 / IPC 302, CrPC 439"
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Case Facts / Brief Summary</label>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Briefly describe what happened, relief sought, and key background..."
                  />
                </div>
              </div>

              <div className="field">
                <label>Opposite Party (auto-checks firm conflicts)</label>
                <input
                  className="input"
                  value={form.oppositeParty}
                  onChange={(e) => setForm({ ...form, oppositeParty: e.target.value })}
                  onBlur={() => runConflictCheck(form.oppositeParty)}
                  required
                />
              </div>

              {conflictMatches.length > 0 && (
                <div className="field">
                  <label>Conflict Override Reason (required to proceed)</label>
                  <input
                    className="input"
                    value={form.conflictOverrideReason}
                    onChange={(e) => setForm({ ...form, conflictOverrideReason: e.target.value })}
                    placeholder="Explain why there is no ethical conflict..."
                    required
                  />
                </div>
              )}

              <div className="form-grid">
                <div className="field">
                  <label>Court Name</label>
                  <input className="input" value={form.courtName} onChange={(e) => setForm({ ...form, courtName: e.target.value })} required />
                </div>
                <div className="field">
                  <label>Courtroom</label>
                  <input className="input" value={form.courtroom} onChange={(e) => setForm({ ...form, courtroom: e.target.value })} />
                </div>
              </div>

              <div className="field">
                <label>Judge Name</label>
                <input className="input" value={form.judgeName} onChange={(e) => setForm({ ...form, judgeName: e.target.value })} />
              </div>

              <button className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating...' : 'Create Case'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
