import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import LoginPage from './pages/LoginPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import AdminUsersPage from './pages/AdminUsersPage';
import LibraryPage from './pages/LibraryPage';

function AppContent() {
  const { user, loading, logout } = useAuth();
  const [currentView, setCurrentView] = useState('home'); // 'home' | 'admin_users' | 'change_password'
  const [activeTest, setActiveTest] = useState(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealth(data))
      .catch((err) => console.error('Health check failed:', err));
  }, []);

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '32px', color: '#2563eb' }}></i>
        <p style={{ marginTop: '1rem', color: '#4b5563' }}>Loading portal...</p>
      </div>
    );
  }

  // 1. Unauthenticated -> Show login-first screen
  if (!user) {
    return <LoginPage />;
  }

  // 2. Forced password change on first login or temporary credentials
  if (user.mustChangePassword) {
    return <ChangePasswordPage />;
  }

  // 3. Admin User Management View
  if (currentView === 'admin_users' && user.role === 'admin') {
    return <AdminUsersPage onBack={() => setCurrentView('home')} />;
  }

  // 4. Voluntary Password Change View
  if (currentView === 'change_password') {
    return <ChangePasswordPage onCancel={() => setCurrentView('home')} />;
  }

  // 5. Main Authenticated Dashboard
  return (
    <div style={styles.layout}>
      {/* Top Navigation Bar */}
      <header style={styles.navbar}>
        <div style={styles.navBrand} onClick={() => setCurrentView('home')}>
          <i className="fa-solid fa-graduation-cap" style={{ fontSize: '22px', color: '#2563eb', marginRight: '10px' }}></i>
          <span style={styles.navTitle}>SSC Mock Portal</span>
        </div>

        <div style={styles.navActions}>
          <div style={styles.userInfo}>
            <span style={styles.userName}>{user.displayName}</span>
            <span style={user.role === 'admin' ? styles.adminBadge : styles.memberBadge}>
              {user.role === 'admin' ? 'Admin' : 'Candidate'}
            </span>
          </div>

          {user.role === 'admin' && (
            <button
              onClick={() => setCurrentView(currentView === 'admin_users' ? 'home' : 'admin_users')}
              style={styles.navBtn}
              title="Admin User Management"
            >
              <i className="fa-solid fa-users-gear" style={{ marginRight: '6px' }}></i>
              Manage Users
            </button>
          )}

          <button
            onClick={() => setCurrentView('change_password')}
            style={styles.navBtnSecondary}
            title="Change Account Password"
          >
            <i className="fa-solid fa-key" style={{ marginRight: '6px' }}></i>
            Password
          </button>

          <button
            onClick={logout}
            style={styles.logoutBtn}
            title="Sign out of your session"
          >
            <i className="fa-solid fa-right-from-bracket" style={{ marginRight: '6px' }}></i>
            Logout
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main style={styles.main}>
        <LibraryPage
          user={user}
          onStartTest={(test) => alert(`Mock Test "${test.title}" selected. Ready for Phase 4 Exam Engine.`)}
        />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

const styles = {
  loadingContainer: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb',
  },
  layout: {
    minHeight: '100vh',
    backgroundColor: '#f3f4f6',
    display: 'flex',
    flexDirection: 'column',
  },
  navbar: {
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #e5e7eb',
    padding: '0.75rem 1.5rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
    flexWrap: 'wrap',
    gap: '0.75rem',
  },
  navBrand: {
    display: 'flex',
    alignItems: 'center',
    cursor: 'pointer',
  },
  navTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    color: '#111827',
  },
  navActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    flexWrap: 'wrap',
  },
  userInfo: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginRight: '0.5rem',
  },
  userName: {
    fontSize: '0.9rem',
    fontWeight: '600',
    color: '#374151',
  },
  adminBadge: {
    backgroundColor: '#dbeafe',
    color: '#1e40af',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
  },
  memberBadge: {
    backgroundColor: '#f3f4f6',
    color: '#4b5563',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '500',
  },
  navBtn: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.45rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '500',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  navBtnSecondary: {
    backgroundColor: '#f3f4f6',
    color: '#374151',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    padding: '0.45rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '500',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  logoutBtn: {
    backgroundColor: '#fee2e2',
    color: '#dc2626',
    border: '1px solid #fecaca',
    borderRadius: '6px',
    padding: '0.45rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '500',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  main: {
    maxWidth: '1000px',
    margin: '0 auto',
    padding: '2rem 1rem',
    width: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  welcomeBanner: {
    backgroundColor: '#ffffff',
    padding: '1.5rem',
    borderRadius: '10px',
    border: '1px solid #e5e7eb',
    boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05)',
  },
  card: {
    backgroundColor: '#ffffff',
    padding: '1.5rem',
    borderRadius: '10px',
    border: '1px solid #e5e7eb',
    boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05)',
  },
};
