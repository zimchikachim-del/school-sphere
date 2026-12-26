import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, Loading, useAuth } from './ui.jsx';
import AppShell from './AppShell.jsx';
import Landing from './pages/Landing.jsx';
import Register from './pages/Register.jsx';
import ApplyStatus from './pages/ApplyStatus.jsx';
import LoginPage from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Applications from './pages/Applications.jsx';
import Students from './pages/Students.jsx';
import StudentRecordPage from './pages/StudentRecord.jsx';
import Academics from './pages/Academics.jsx';
import Staff from './pages/Staff.jsx';
import Attendance from './pages/Attendance.jsx';
import Results from './pages/Results.jsx';
import Fees from './pages/Fees.jsx';
import Announcements from './pages/Announcements.jsx';
import Notifications from './pages/Notifications.jsx';
import MyRecords from './pages/MyRecords.jsx';
import MyChildren from './pages/MyChildren.jsx';
import ChildRecord from './pages/ChildRecord.jsx';
import Profile from './pages/Profile.jsx';
import Platform from './pages/Platform.jsx';

function Protected() {
  const { loading, user } = useAuth();
  const location = useLocation();
  if (loading) return <Loading label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'super_admin' && location.pathname.startsWith('/app')) return <Navigate to="/platform" replace />;
  if (user.role !== 'super_admin' && location.pathname.startsWith('/platform')) return <Navigate to="/app" replace />;
  return <Outlet />;
}

function RoleGate({ roles, children }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) {
    return (
      <div className="card">
        <h2>Not available for your role</h2>
        <p className="muted">This page is only available to: {roles.join(', ')}.</p>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/register" element={<Register />} />
        <Route path="/apply/status" element={<ApplyStatus />} />
        <Route path="/login" element={<LoginPage />} />

        <Route element={<Protected />}>
          <Route element={<AppShell />}>
            <Route path="/app" element={<Dashboard />} />
            <Route path="/app/applications" element={<RoleGate roles={['admin']}><Applications /></RoleGate>} />
            <Route path="/app/students" element={<RoleGate roles={['admin']}><Students /></RoleGate>} />
            <Route path="/app/students/:id" element={<RoleGate roles={['admin']}><StudentRecordPage /></RoleGate>} />
            <Route path="/app/academics" element={<RoleGate roles={['admin']}><Academics /></RoleGate>} />
            <Route path="/app/staff" element={<RoleGate roles={['admin']}><Staff /></RoleGate>} />
            <Route path="/app/attendance" element={<RoleGate roles={['admin', 'teacher']}><Attendance /></RoleGate>} />
            <Route path="/app/results" element={<RoleGate roles={['admin', 'teacher']}><Results /></RoleGate>} />
            <Route path="/app/fees" element={<RoleGate roles={['admin']}><Fees /></RoleGate>} />
            <Route path="/app/announcements" element={<Announcements />} />
            <Route path="/app/notifications" element={<Notifications />} />
            <Route path="/app/records" element={<RoleGate roles={['student']}><MyRecords /></RoleGate>} />
            <Route path="/app/children" element={<RoleGate roles={['parent']}><MyChildren /></RoleGate>} />
            <Route path="/app/children/:id" element={<RoleGate roles={['parent']}><ChildRecord /></RoleGate>} />
            <Route path="/app/profile" element={<Profile />} />
            <Route path="/platform" element={<RoleGate roles={['super_admin']}><Platform /></RoleGate>} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
