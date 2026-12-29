import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { getErrorMessage } from '../api/axiosClient.js';

export default function AcceptInvitePage() {
  const [params] = useSearchParams();
  const { acceptInvite } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    token: params.get('token') || '',
    name: '',
    phone: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await acceptInvite(form);
      navigate('/dashboard');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not accept invite.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1 style={{ margin: '0 0 6px', fontSize: 21 }}>Accept Firm Invitation</h1>
        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: '#64748b' }}>
          Set up your account using your single-use invitation token.
        </p>
        {error && <div className="alert alert-red">{error}</div>}
        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
          <div className="field">
            <label>Invite Token</label>
            <input className="input mono" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} required />
          </div>
          <div className="field">
            <label>Full Name</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div className="field">
            <label>Phone (optional)</label>
            <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="field">
            <label>Create Password (min 8 chars)</label>
            <input className="input" type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Activating...' : 'Activate Account'}
          </button>
        </form>
        <div style={{ marginTop: 14, fontSize: 13 }}>
          <Link to="/login">Back to login</Link>
        </div>
      </div>
    </div>
  );
}
