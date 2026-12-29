import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import AppShell from './layouts/AppShell.jsx';
import LoginPage from './pages/LoginPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import FirmSignupPage from './pages/FirmSignupPage.jsx';
import ClientSignupPage from './pages/ClientSignupPage.jsx';
import AcceptInvitePage from './pages/AcceptInvitePage.jsx';
import PublicVerifyPage from './pages/PublicVerifyPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import CasesPage from './pages/CasesPage.jsx';
import CaseDetailPage from './pages/CaseDetailPage.jsx';
import HearingsPage from './pages/HearingsPage.jsx';
import TasksPage from './pages/TasksPage.jsx';
import TeamPage from './pages/TeamPage.jsx';
import AuditLogPage from './pages/AuditLogPage.jsx';

function Protected({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#64748b' }}>
        Loading CaseVault...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return children;
}

function HomeRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#64748b' }}>
        Loading CaseVault...
      </div>
    );
  }
  return user ? <Navigate to="/dashboard" replace /> : <LandingPage />;
}

export default function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<HomeRoute />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup-firm" element={<FirmSignupPage />} />
      <Route path="/signup-client" element={<ClientSignupPage />} />
      <Route path="/accept-invite" element={<AcceptInvitePage />} />
      <Route path="/verify" element={<PublicVerifyPage />} />

      {/* Authenticated portal */}
      <Route
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/cases" element={<CasesPage />} />
        <Route path="/cases/:caseId" element={<CaseDetailPage />} />
        <Route path="/hearings" element={<HearingsPage />} />
        <Route
          path="/tasks"
          element={
            <Protected roles={['FIRM_ADMIN', 'JUNIOR_ADVOCATE']}>
              <TasksPage />
            </Protected>
          }
        />
        <Route
          path="/team"
          element={
            <Protected roles={['FIRM_ADMIN']}>
              <TeamPage />
            </Protected>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <Protected roles={['FIRM_ADMIN']}>
              <AuditLogPage />
            </Protected>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
