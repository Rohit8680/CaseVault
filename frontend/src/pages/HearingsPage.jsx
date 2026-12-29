import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDateTime, triggerBlobDownload } from '../utils/format.js';

export default function HearingsPage() {
  const { user } = useAuth();
  const tz = user?.firm?.defaultTimezone || 'Asia/Kolkata';
  const [hearings, setHearings] = useState([]);
  const [causeDate, setCauseDate] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/hearings')
      .then((res) => setHearings(res.data.hearings || []))
      .catch((err) => setError(getErrorMessage(err)));
  }, []);

  const exportCauseListPdf = async () => {
    setError('');
    try {
      const res = await api.get('/hearings/cause-list/pdf', {
        params: { date: causeDate, timezone: tz },
        responseType: 'blob',
      });
      triggerBlobDownload(res.data, `cause-list-${causeDate}.pdf`);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Hearings & Daily Cause List</h1>
          <p className="page-subtitle">UTC timestamps displayed in {tz} with automatic court clash detection</p>
        </div>

        {user?.role !== 'CLIENT' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="date" className="input" style={{ width: 'auto' }} value={causeDate} onChange={(e) => setCauseDate(e.target.value)} />
            <button className="btn btn-primary" onClick={exportCauseListPdf}>
              <Download size={15} /> Export Cause List PDF
            </button>
          </div>
        )}
      </div>

      {error && <div className="alert alert-red">{error}</div>}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date & Time ({tz})</th>
              <th>Case</th>
              <th>Court & Room</th>
              <th>Advocate</th>
              <th>Purpose</th>
              <th>Status</th>
              {user?.role !== 'CLIENT' && <th>Clash</th>}
            </tr>
          </thead>
          <tbody>
            {hearings.map((h) => (
              <tr key={h._id}>
                <td>{formatDateTime(h.scheduledStartAt, tz)}</td>
                <td>
                  <Link to={`/cases/${h.caseId?._id}`} style={{ fontWeight: 700 }}>{h.caseId?.caseNumber}</Link>
                  <div style={{ fontSize: 12, color: '#64748b' }}>{h.caseId?.title}</div>
                </td>
                <td>{h.courtName} {h.courtroom ? `(${h.courtroom})` : ''}</td>
                <td>{h.advocateId?.name}</td>
                <td>{h.purpose}</td>
                <td><span className="badge badge-slate">{h.status}</span></td>
                {user?.role !== 'CLIENT' && (
                  <td>
                    {h.clashWarning?.hasClash ? <span className="badge badge-red">CLASH</span> : <span className="badge badge-green">Clear</span>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
