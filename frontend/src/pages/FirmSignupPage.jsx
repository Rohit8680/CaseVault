import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { getErrorMessage } from '../api/axiosClient.js';

export default function FirmSignupPage() {
  const { signupFirm } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    firmName: '',
    firmSlug: '',
    timezone: 'Asia/Kolkata',
    adminName: '',
    email: '',
    password: '',
    barCouncilId: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signupFirm({
        ...form,
        firmSlug: form.firmSlug || undefined,
      });
      navigate('/dashboard');
    } catch (err) {
      setError(getErrorMessage(err, 'Signup failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 520 }}>
        <h1 style={{ margin: '0 0 4px', fontSize: 22 }}>Register Law Firm Workspace</h1>
        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: '#64748b' }}>
          Creates an isolated tenant workspace with a Senior Advocate / Firm Admin account.
        </p>

        {error && <div className="alert alert-red">{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
          <div className="form-grid">
            <div className="field">
              <label>Law Firm Name</label>
              <input className="input" value={form.firmName} onChange={(e) => setForm({ ...form, firmName: e.target.value })} required />
            </div>
            <div className="field">
              <label>Workspace Slug (optional)</label>
              <input className="input" placeholder="e.g. kapoor-legal" value={form.firmSlug} onChange={(e) => setForm({ ...form, firmSlug: e.target.value })} />
            </div>
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Senior Advocate Name</label>
              <input className="input" value={form.adminName} onChange={(e) => setForm({ ...form, adminName: e.target.value })} required />
            </div>
            <div className="field">
              <label>Bar Council ID (optional)</label>
              <input className="input" value={form.barCouncilId} onChange={(e) => setForm({ ...form, barCouncilId: e.target.value })} />
            </div>
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Email</label>
              <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            </div>
            <div className="field">
              <label>Timezone</label>
              <select className="select" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">UTC</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>Password (min 8 chars)</label>
            <input className="input" type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating workspace...' : 'Create Law Firm Workspace'}
          </button>
        </form>

        <div style={{ marginTop: 16, fontSize: 13 }}>
          Already registered? <Link to="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
