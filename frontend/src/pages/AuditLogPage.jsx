import React, { useEffect, useState } from 'react';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDateTime } from '../utils/format.js';

export default function AuditLogPage() {
  const { user } = useAuth();
  const tz = user?.firm?.defaultTimezone || 'Asia/Kolkata';
  const [logs, setLogs] = useState([]);
  const [actionFilter, setActionFilter] = useState('');
  const [error, setError] = useState('');

  const load = async (action = actionFilter) => {
    try {
      const { data } = await api.get('/audit-logs', { params: action ? { action } : {} });
      setLogs(data.logs || []);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  useEffect(() => {
    load('');
  }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Append-Only Security Audit Log</h1>
          <p className="page-subtitle">Read-only ledger of sensitive firm actions (no update or delete APIs exist)</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            style={{ width: 220 }}
            placeholder="Filter by action (e.g. DOC_DOWNLOADED)"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          />
          <button className="btn btn-secondary" onClick={() => load(actionFilter)}>Filter</button>
        </div>
      </div>

      {error && <div className="alert alert-red">{error}</div>}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time ({tz})</th>
              <th>Action</th>
              <th>Actor</th>
              <th>IP</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log._id}>
                <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(log.occurredAt, tz)}</td>
                <td><span className="badge badge-slate mono">{log.action}</span></td>
                <td>
                  <div>{log.actorId?.name || log.actorRole}</div>
                  <div style={{ fontSize: 11.5, color: '#64748b' }}>{log.actorRole}</div>
                </td>
                <td className="mono">{log.ip || '-'}</td>
                <td className="mono" style={{ fontSize: 11.5, maxWidth: 320, wordBreak: 'break-word' }}>
                  {JSON.stringify(log.metadata || {})}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
