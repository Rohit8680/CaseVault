import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Briefcase,
  Calendar,
  CheckSquare,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { api } from '../api/axiosClient.js';

const ROLE_LABELS = {
  FIRM_ADMIN: 'Senior Advocate / Admin',
  JUNIOR_ADVOCATE: 'Junior Advocate',
  CLIENT: 'Client',
};

export default function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifs, setNotifs] = useState([]);

  const loadNotifications = async () => {
    try {
      const { data } = await api.get('/notifications');
      setNotifs(data.notifications || []);
      setUnread(data.unreadCount || 0);
    } catch {
      // ignore background poll failures
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const markRead = async (id) => {
    await api.patch(`/notifications/${id}/read`);
    loadNotifications();
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">CV</div>
          <div>
            <div className="brand-title">CaseVault</div>
            <div className="brand-sub">{user?.firm?.name || 'Legal Portal'}</div>
          </div>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column' }}>
          <NavLink to="/dashboard" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <LayoutDashboard size={17} /> Dashboard
          </NavLink>
          <NavLink to="/cases" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Briefcase size={17} /> Cases
          </NavLink>
          <NavLink to="/hearings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Calendar size={17} /> Hearings & Cause List
          </NavLink>
          {user?.role !== 'CLIENT' && (
            <NavLink to="/tasks" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              <CheckSquare size={17} /> Tasks & Deadlines
            </NavLink>
          )}
          {user?.role === 'FIRM_ADMIN' && (
            <>
              <NavLink to="/team" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <Users size={17} /> Team & Invites
              </NavLink>
              <NavLink to="/audit-logs" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <ShieldCheck size={17} /> Audit Log
              </NavLink>
            </>
          )}
          <NavLink to="/verify" className="nav-link" target="_blank" rel="noreferrer">
            <FileCheck2 size={17} /> Public Verify
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <div style={{ padding: '0 10px 10px', fontSize: 12.5 }}>
            <div style={{ color: '#fff', fontWeight: 600 }}>{user?.name}</div>
            <div style={{ color: '#94a3b8' }}>{ROLE_LABELS[user?.role] || user?.role}</div>
          </div>
          <button
            className="nav-link"
            onClick={handleLogout}
            style={{ width: '100%', background: 'transparent', border: 'none', cursor: 'pointer' }}
          >
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5 }}>
            <span className="badge badge-slate">Workspace: {user?.firm?.slug}</span>
            <span className="badge badge-blue">TZ: {user?.firm?.defaultTimezone || 'Asia/Kolkata'}</span>
          </div>
          <div style={{ position: 'relative' }}>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setShowNotifs((v) => !v);
                if (!showNotifs) loadNotifications();
              }}
            >
              <Bell size={15} />
              Notifications {unread > 0 && <span className="badge badge-red">{unread}</span>}
            </button>

            {showNotifs && (
              <div
                className="card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 8px)',
                  width: 340,
                  maxHeight: 380,
                  overflowY: 'auto',
                  padding: 12,
                  zIndex: 40,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Recent Alerts</div>
                {notifs.length === 0 ? (
                  <div style={{ color: '#64748b', fontSize: 13 }}>No notifications yet.</div>
                ) : (
                  notifs.map((n) => (
                    <div
                      key={n._id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: n.isRead ? 'transparent' : '#eff6ff',
                        borderBottom: '1px solid #e2e8f0',
                        marginBottom: 4,
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ fontWeight: 600 }}>{n.title}</div>
                      <div style={{ color: '#475569' }}>{n.message}</div>
                      {!n.isRead && (
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ marginTop: 6, padding: '3px 8px', fontSize: 11 }}
                          onClick={() => markRead(n._id)}
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </header>

        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
