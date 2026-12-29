import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';

export default function ClientSignupPage() {
  const [form, setForm] = useState({
    firmSlug: 'mehta-associates',
    name: '',
    email: '',
    phone: '',
    password: '',
    signupNote: '',
  });
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post('/auth/signup-client', form);
      setSuccessMsg(data.message);
    } catch (err) {
      setError(getErrorMessage(err, 'Registration failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 480 }}>
        <h1 style={{ margin: '0 0 6px', fontSize: 21 }}>Client Portal Registration</h1>
        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: '#64748b' }}>
          Create your own private password. Your law firm will approve your request and grant access to your case.
        </p>

        {error && <div className="alert alert-red">{error}</div>}

        {successMsg ? (
          <div className="alert alert-green" style={{ flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
              <CheckCircle2 size={18} /> Request Sent to Law Firm
            </div>
            <div>{successMsg}</div>
            <Link to="/login" className="btn btn-primary btn-sm" style={{ marginTop: 6, width: 'fit-content' }}>
              Go to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
            <div className="field">
              <label>Law Firm Workspace Slug</label>
              <input
                className="input"
                value={form.firmSlug}
                onChange={(e) => setForm({ ...form, firmSlug: e.target.value })}
                placeholder="e.g. mehta-associates"
                required
              />
            </div>
            <div className="field">
              <label>Your Full Name</label>
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Aarti Sharma"
                required
              />
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Email</label>
                <input
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Phone (optional)</label>
                <input
                  className="input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
            </div>
            <div className="field">
              <label>Case Reference / Note for Firm (optional)</label>
              <input
                className="input"
                value={form.signupNote}
                onChange={(e) => setForm({ ...form, signupNote: e.target.value })}
                placeholder="e.g. Divorce case HMA 412/2026"
              />
            </div>
            <div className="field">
              <label>Create Private Password (min 8 chars)</label>
              <input
                className="input"
                type="password"
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
              />
            </div>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Submitting...' : 'Register as Client'}
            </button>
          </form>
        )}

        <div style={{ marginTop: 16, fontSize: 13 }}>
          Already approved? <Link to="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
