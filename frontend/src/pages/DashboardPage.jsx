import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Calendar, ArrowRight } from 'lucide-react';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDateTime, formatInrFromPaise } from '../utils/format.js';

export default function DashboardPage() {
  const { user } = useAuth();
  const tz = user?.firm?.defaultTimezone || 'Asia/Kolkata';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/dashboard/summary')
      .then((res) => setData(res.data))
      .catch((err) => setError(getErrorMessage(err)));
  }, []);

  if (error) return <div className="alert alert-red">{error}</div>;
  if (!data) return <div style={{ color: '#64748b' }}>Loading dashboard...</div>;

  const { stats, billing, upcomingHearings } = data;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Welcome back, {user?.name}</h1>
          <p className="page-subtitle">
            {user?.firm?.name} • Live role-isolated overview ({tz})
          </p>
        </div>
        <Link to="/cases" className="btn btn-primary">
          Open Cases <ArrowRight size={15} />
        </Link>
      </div>

      {stats.escalatedTasks > 0 && user?.role === 'FIRM_ADMIN' && (
        <div className="alert alert-red">
          <AlertTriangle size={18} />
          <div>
            <strong>{stats.escalatedTasks} overdue task(s)</strong> have been auto-escalated to you.{' '}
            <Link to="/tasks" style={{ color: '#b91c1c', fontWeight: 700 }}>
              Review Escalations →
            </Link>
          </div>
        </div>
      )}

      {stats.courtClashes > 0 && user?.role !== 'CLIENT' && (
        <div className="alert alert-amber">
          <AlertTriangle size={18} />
          <div>
            <strong>{stats.courtClashes} overlapping court hearing(s)</strong> flagged for clash review.{' '}
            <Link to="/hearings" style={{ color: '#b45309', fontWeight: 700 }}>
              Check Calendar →
            </Link>
          </div>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Active Cases</div>
          <div className="stat-value">{stats.activeCases}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Hearings (Next 7d)</div>
          <div className="stat-value">{stats.upcomingHearings7d}</div>
        </div>
        {user?.role !== 'CLIENT' && (
          <div className="stat-card">
            <div className="stat-label">Open Tasks</div>
            <div className="stat-value">{stats.pendingTasks}</div>
          </div>
        )}
        {billing && (
          <>
            <div className="stat-card">
              <div className="stat-label">Fees Due</div>
              <div className="stat-value" style={{ color: '#b45309' }}>
                {formatInrFromPaise(billing.duePaise)}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Fees Paid</div>
              <div className="stat-value" style={{ color: '#15803d' }}>
                {formatInrFromPaise(billing.paidPaise)}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calendar size={17} /> Upcoming Hearings (Next 7 Days)
          </h2>
          <Link to="/hearings" style={{ fontSize: 13 }}>View All</Link>
        </div>

        {upcomingHearings.length === 0 ? (
          <div style={{ color: '#64748b', fontSize: 13.5 }}>No hearings scheduled in the next 7 days.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date & Time ({tz})</th>
                  <th>Case</th>
                  <th>Court</th>
                  <th>Purpose</th>
                  {user?.role !== 'CLIENT' && <th>Status</th>}
                </tr>
              </thead>
              <tbody>
                {upcomingHearings.map((h) => (
                  <tr key={h._id}>
                    <td>{formatDateTime(h.scheduledStartAt, tz)}</td>
                    <td>
                      <Link to={`/cases/${h.caseId?._id}`} style={{ fontWeight: 600 }}>
                        {h.caseId?.caseNumber}
                      </Link>
                      <div style={{ fontSize: 12, color: '#64748b' }}>{h.caseId?.title}</div>
                    </td>
                    <td>{h.courtName}</td>
                    <td>{h.purpose}</td>
                    {user?.role !== 'CLIENT' && (
                      <td>
                        {h.hasClash ? (
                          <span className="badge badge-red">CLASH</span>
                        ) : (
                          <span className="badge badge-green">Clear</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
