import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getErrorMessage } from '../api/axiosClient.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDateTime } from '../utils/format.js';

export default function TasksPage() {
  const { user } = useAuth();
  const tz = user?.firm?.defaultTimezone || 'Asia/Kolkata';
  const [tasks, setTasks] = useState([]);
  const [onlyEscalated, setOnlyEscalated] = useState(false);
  const [error, setError] = useState('');

  const loadTasks = async (escalated = onlyEscalated) => {
    try {
      const { data } = await api.get('/tasks', { params: escalated ? { escalated: 'true' } : {} });
      setTasks(data.tasks || []);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  useEffect(() => {
    loadTasks(onlyEscalated);
  }, [onlyEscalated]);

  const updateStatus = async (taskId, status) => {
    try {
      await api.patch(`/tasks/${taskId}`, { status });
      loadTasks();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Tasks & Filing Deadlines</h1>
          <p className="page-subtitle">Overdue Junior Advocate tasks automatically escalate to Senior Advocate</p>
        </div>
        {user?.role === 'FIRM_ADMIN' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600 }}>
            <input type="checkbox" checked={onlyEscalated} onChange={(e) => setOnlyEscalated(e.target.checked)} />
            Show Escalated Only
          </label>
        )}
      </div>

      {error && <div className="alert alert-red">{error}</div>}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Case</th>
              <th>Assignee</th>
              <th>Due ({tz})</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t._id}>
                <td>
                  <strong>{t.title}</strong>
                  {t.isEscalated && <span className="badge badge-red" style={{ marginLeft: 8 }}>ESCALATED</span>}
                </td>
                <td><Link to={`/cases/${t.caseId?._id}`}>{t.caseId?.caseNumber}</Link></td>
                <td>{t.assignedTo?.name}</td>
                <td>{formatDateTime(t.dueAt, tz)}</td>
                <td><span className="badge badge-slate">{t.priority}</span></td>
                <td><span className={`badge ${t.status === 'COMPLETED' ? 'badge-green' : 'badge-blue'}`}>{t.status}</span></td>
                <td>
                  {t.status !== 'COMPLETED' && (
                    <button className="btn btn-secondary btn-sm" onClick={() => updateStatus(t._id, 'COMPLETED')}>
                      Mark Completed
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
