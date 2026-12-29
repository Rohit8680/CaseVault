import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileUp, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { formatDateTime } from '../utils/format.js';

export default function PublicVerifyPage() {
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!file) return;
    setError('');
    setResult(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post('/verify/document-integrity', fd);
      setResult(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Verification failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page" style={{ background: '#f1f5f9' }}>
      <div className="card" style={{ width: '100%', maxWidth: 580, padding: 30 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <ShieldCheck size={28} color="#2563eb" />
          <h1 style={{ margin: 0, fontSize: 22 }}>Verify Document Integrity</h1>
        </div>
        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: '#475569' }}>
          Upload any PDF to compute its SHA-256 fingerprint via our Core Java Engine and check whether an
          identical byte-for-byte copy was uploaded to CaseVault. <strong>Files are never stored.</strong>
        </p>

        {error && <div className="alert alert-red">{error}</div>}

        <form onSubmit={handleVerify} style={{ display: 'grid', gap: 14 }}>
          <label
            style={{
              border: '2px dashed #cbd5e1',
              borderRadius: 10,
              padding: 26,
              textAlign: 'center',
              cursor: 'pointer',
              background: '#f8fafc',
            }}
          >
            <FileUp size={26} color="#2563eb" />
            <div style={{ fontWeight: 600, marginTop: 8 }}>
              {file ? file.name : 'Choose a PDF file to verify'}
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              Strict %PDF- header check • Max 20 MB • No login required
            </div>
            <input
              type="file"
              accept="application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setResult(null);
              }}
            />
          </label>

          <button className="btn btn-primary" disabled={!file || busy}>
            {busy ? 'Computing SHA-256 via Java Engine...' : 'Verify Integrity'}
          </button>
        </form>

        {result && (
          <div
            className={`alert ${result.status === 'INTEGRITY_VERIFIED' ? 'alert-green' : 'alert-amber'}`}
            style={{ marginTop: 18, flexDirection: 'column', gap: 8 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
              {result.status === 'INTEGRITY_VERIFIED' ? <CheckCircle2 size={20} /> : <ShieldAlert size={20} />}
              {result.status === 'INTEGRITY_VERIFIED' ? 'INTEGRITY VERIFIED' : 'NOT FOUND / MODIFIED'}
            </div>
            <div>{result.message}</div>
            {result.earliestUploadedAt && (
              <div>
                <strong>Earliest Recorded Upload:</strong> {formatDateTime(result.earliestUploadedAt, 'Asia/Kolkata')} (IST)
              </div>
            )}
            <div className="mono" style={{ wordBreak: 'break-all', fontSize: 11.5 }}>
              SHA-256: {result.sha256Hex}
            </div>
            <div style={{ fontSize: 12, opacity: 0.9 }}>{result.disclaimer}</div>
          </div>
        )}

        <div style={{ marginTop: 18, fontSize: 13, color: '#64748b' }}>
          Zero confidential details (firm, case, client, or filename) are ever disclosed on this page. •{' '}
          <Link to="/login">Portal Login</Link>
        </div>
      </div>
    </div>
  );
}
