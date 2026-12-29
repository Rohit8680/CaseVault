import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';

export default function TeamPage() {
  const [members, setMembers] = useState([]);
  const [pendingClients, setPendingClients] = useState([]);
  const [selectedCasesByClient, setSelectedCasesByClient] = useState({});
  const [invites, setInvites] = useState([]);
  const [cases, setCases] = useState([]);
  const [form, setForm] = useState({ email: '', role: 'CLIENT', caseIds: [] });
  const [inviteResult, setInviteResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const [tRes, cRes] = await Promise.all([api.get('/firm/team'), api.get('/cases')]);
      setMembers(tRes.data.members || []);
      setPendingClients(tRes.data.pendingClients || []);
      setInvites(tRes.data.invites || []);
      setCases(cRes.data.cases || []);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const sendInvite = async (e) => {
    e.preventDefault();
    setError('');
    setInviteResult(null);
    setCopied(false);
    try {
      const { data } = await api.post('/firm/invites', form);
      setForm({ email: '', role: 'CLIENT', caseIds: [] });
      setInviteResult({
        email: data.invite.email,
        role: data.invite.role,
        devInviteUrl: data.devInviteUrl || '',
      });
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const copyLink = async (url) => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const approveClient = async (userId) => {
    setError('');
    try {
      const cid = selectedCasesByClient[userId];
      await api.post(`/firm/pending-clients/${userId}/approve`, {
        caseIds: cid ? [cid] : [],
      });
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const rejectClient = async (userId) => {
    setError('');
    try {
      await api.post(`/firm/pending-clients/${userId}/reject`);
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const toggleStatus = async (userId, currentStatus) => {
    const next = currentStatus === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    try {
      await api.patch(`/firm/team/${userId}/status`, { status: next });
      load();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Team & Client Invites</h1>
          <p className="page-subtitle">
            Single-use 7-day invite links — users set their own password privately
          </p>
        </div>
      </div>

      {error && <div className="alert alert-red">{error}</div>}

      {pendingClients.length > 0 && (
        <div className="card" style={{ borderColor: '#fbbf24', background: '#fffbeb' }}>
          <h3 style={{ marginTop: 0, fontSize: 15, color: '#b45309' }}>
            Pending Client Registration Requests ({pendingClients.length})
          </h3>
          <div style={{ display: 'grid', gap: 10 }}>
            {pendingClients.map((pc) => (
              <div
                key={pc._id}
                style={{
                  background: '#fff',
                  border: '1px solid #fde68a',
                  borderRadius: 8,
                  padding: 12,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div>
                  <strong>{pc.name}</strong> ({pc.email})
                  {pc.signupNote && (
                    <div style={{ fontSize: 12.5, color: '#475569', marginTop: 2 }}>
                      Note: {pc.signupNote}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ width: 220 }}
                    value={selectedCasesByClient[pc._id] || ''}
                    onChange={(e) =>
                      setSelectedCasesByClient({ ...selectedCasesByClient, [pc._id]: e.target.value })
                    }
                  >
                    <option value="">Select case to grant...</option>
                    {cases.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.caseNumber} — {c.title}
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-primary btn-sm" onClick={() => approveClient(pc._id)}>
                    Approve & Grant Access
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => rejectClient(pc._id)}>
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {inviteResult && (
        <div className="alert alert-green" style={{ flexDirection: 'column', gap: 8 }}>
          <div>
            <strong>Invite Sent!</strong> {inviteResult.email} ({inviteResult.role}) will set their own password using the private link.
          </div>
          {inviteResult.devInviteUrl && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => copyLink(inviteResult.devInviteUrl)}
              >
                <Copy size={14} /> {copied ? 'Copied!' : 'Copy Invite Link'}
              </button>
              <a
                href={inviteResult.devInviteUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary btn-sm"
              >
                <ExternalLink size={14} /> Open Invite Page
              </a>
            </div>
          )}
        </div>
      )}

      <form onSubmit={sendInvite} className="card">
        <h3 style={{ marginTop: 0, fontSize: 15 }}>Invite Client or Advocate</h3>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: '#64748b' }}>
          For security, admins never set user passwords. The invited person receives a single-use link to create their own password.
        </p>
        <div className="form-grid">
          <div className="field">
            <label>Email</label>
            <input
              className="input"
              type="email"
              placeholder="aarti@gmail.com"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label>Role</label>
            <select
              className="select"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
            >
              <option value="CLIENT">Client</option>
              <option value="JUNIOR_ADVOCATE">Junior Advocate / Clerk</option>
              <option value="FIRM_ADMIN">Firm Admin / Senior Advocate</option>
            </select>
          </div>
          <div className="field">
            <label>Pre-assign Case (optional)</label>
            <select
              className="select"
              value={form.caseIds[0] || ''}
              onChange={(e) => setForm({ ...form, caseIds: e.target.value ? [e.target.value] : [] })}
            >
              <option value="">None</option>
              {cases.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.caseNumber} — {c.title}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>
          Generate & Send Invite Link
        </button>
      </form>

      <div className="card table-wrap">
        <h3 style={{ marginTop: 0, fontSize: 15 }}>Active & Disabled Members ({members.length})</h3>
        <table>
          <thead>
            <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m._id}>
                <td><strong>{m.name}</strong></td>
                <td>{m.email}</td>
                <td><span className="badge badge-blue">{m.role}</span></td>
                <td><span className={`badge ${m.status === 'ACTIVE' ? 'badge-green' : 'badge-red'}`}>{m.status}</span></td>
                <td>
                  <button className="btn btn-secondary btn-sm" onClick={() => toggleStatus(m._id, m.status)}>
                    {m.status === 'ACTIVE' ? 'Disable' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {invites.length > 0 && (
        <div className="card table-wrap">
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Pending Invites</h3>
          <table>
            <thead><tr><th>Email</th><th>Role</th><th>Expires</th></tr></thead>
            <tbody>
              {invites.map((inv) => (
                <tr key={inv._id}>
                  <td>{inv.email}</td>
                  <td><span className="badge badge-slate">{inv.role}</span></td>
                  <td>{new Date(inv.expiresAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
