import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { getErrorMessage } from '../api/axiosClient.js';

const DEMO_USERS = [
  { label: 'Mehta Admin', firmSlug: 'mehta-associates', email: 'rohan@mehtalaw.in' },
  { label: 'Mehta Junior', firmSlug: 'mehta-associates', email: 'priya@mehtalaw.in' },
  { label: 'Mehta Client', firmSlug: 'mehta-associates', email: 'vikram@abccorp.in' },
  { label: 'Verma Admin', firmSlug: 'verma-chambers', email: 'ananya@vermachambers.in' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ firmSlug: 'mehta-associates', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(form);
      navigate('/dashboard');
    } catch (err) {
      setError(getErrorMessage(err, 'Login failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <div className="brand-mark">CV</div>
          <div>
            <h1 style={{ margin: 0, fontSize: 20 }}>CaseVault</h1>
            <div style={{ fontSize: 12.5, color: '#64748b' }}>Multi-Tenant Legal Case & Document Portal</div>
          </div>
        </div>

        {error && <div className="alert alert-red">{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 13 }}>
          <div className="field">
            <label>Law Firm Workspace Slug</label>
            <input
              className="input"
              value={form.firmSlug}
              onChange={(e) => setForm({ ...form, firmSlug: e.target.value })}
              placeholder="mehta-associates"
              required
            />
          </div>
          <div className="field">
            <label>Email Address</label>
            <input
              className="input"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="you@lawfirm.in"
              required
            />
          </div>
          <div className="field">
            <label>Password</label>
            <input
              className="input"
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
            />
          </div>
          <button className="btn btn-primary" disabled={busy} style={{ marginTop: 4 }}>
            {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: '#64748b', marginBottom: 8 }}>
            Seeded Demo Quick-Fill (password: <span className="mono">Demo@1234</span>)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setForm({ firmSlug: u.firmSlug, email: u.email, password: 'Demo@1234' })}
              >
                {u.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 18, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, fontSize: 13 }}>
          <Link to="/signup-client" style={{ fontWeight: 600 }}>Client Sign Up</Link>
          <Link to="/signup-firm">Register Law Firm</Link>
          <Link to="/verify" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ShieldCheck size={14} /> Verify PDF
          </Link>
        </div>
      </div>
    </div>
  );
}
