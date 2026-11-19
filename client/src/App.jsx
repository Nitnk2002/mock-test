import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import LoginPage from './pages/LoginPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import AdminUsersPage from './pages/AdminUsersPage';
import LibraryPage from './pages/LibraryPage';
import InstructionsModal from './components/InstructionsModal';
import ExamPage from './pages/ExamPage';
import ResultPage from './pages/ResultPage';
import AttemptsHistoryPage from './pages/AttemptsHistoryPage';
import BookmarksPage from './pages/BookmarksPage';
import AnalyticsPage from './pages/AnalyticsPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import Toast from './components/Toast';

function AppContent() {
  const { user, loading, logout } = useAuth();
  const [activeAttemptId, setActiveAttemptId] = useState(() => {
    try {
      const saved = sessionStorage.getItem('active_attempt_id');
      return saved ? Number(saved) : null;
    } catch {
      return null;
    }
  });
  const [currentView, setCurrentView] = useState(() => {
    try {
      const saved = sessionStorage.getItem('active_attempt_id');
      return saved ? 'exam' : 'home';
    } catch {
      return 'home';
    }
  });
  const [activeTest, setActiveTest] = useState(null);
  const [viewAttemptId, setViewAttemptId] = useState(null);
  const [activeAttemptLang, setActiveAttemptLang] = useState('en');
  const [inProgressAttempt, setInProgressAttempt] = useState(null);
  const [startingTest, setStartingTest] = useState(false);
  const [toast, setToast] = useState(null);

  const showError = (message) => setToast({ message, type: 'error' });
  const showSuccess = (message) => setToast({ message, type: 'success' });

  // Check for any active attempt on mount or returning to home
  const fetchActiveAttempt = async () => {
    if (!user) return;
    try {
      const res = await fetch('/api/attempts/active');
      if (res.ok) {
        const data = await res.json();
        setInProgressAttempt(data.activeAttempt || null);
      }
    } catch (err) {
      console.warn('Failed to query active attempt:', err);
    }
  };

  // Keep sessionStorage in sync with activeAttemptId
  useEffect(() => {
    if (activeAttemptId) {
      sessionStorage.setItem('active_attempt_id', activeAttemptId);
    } else {
      sessionStorage.removeItem('active_attempt_id');
    }
  }, [activeAttemptId]);

  useEffect(() => {
    if (user && !user.mustChangePassword && currentView === 'home') {
      fetchActiveAttempt();
    }
  }, [user, currentView]);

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

  // 3. In-Progress Exam Mode (Full screen, no outer navbar)
  if (currentView === 'exam' && activeAttemptId) {
    return (
      <ExamPage
        attemptId={activeAttemptId}
        initialLang={activeAttemptLang}
        onSubmitted={(result) => {
          const finishedId = result.attemptId || result.id || activeAttemptId;
          setActiveAttemptId(null);
          setViewAttemptId(finishedId);
          setCurrentView('result');
          fetchActiveAttempt();
        }}
        onExit={() => {
          setActiveAttemptId(null);
          setCurrentView('home');
          fetchActiveAttempt();
        }}
      />
    );
  }

  // 4. Scorecard & Review View
  if (currentView === 'result' && viewAttemptId) {
    return (
      <ResultPage
        attemptId={viewAttemptId}
        onBackToLibrary={() => {
          setViewAttemptId(null);
          setCurrentView('home');
          fetchActiveAttempt();
        }}
        onRetakeTest={async (testId) => {
          try {
            const res = await fetch('/api/attempts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ testId }),
            });
            const data = await res.json();
            if (res.ok) {
              const newAttemptId = data.attemptId || data.attempt?.id || data.id;
              if (!newAttemptId) {
                throw new Error(data.error || 'Server did not return a valid attempt ID');
              }
              setViewAttemptId(null);
              setActiveAttemptId(newAttemptId);
              setActiveAttemptLang('en');
              setCurrentView('exam');
            } else {
              showError(data.error || 'Failed to retake test');
            }
          } catch (e) {
            showError(`Error starting test: ${e.message}`);
          }
        }}
      />
    );
  }

  // 5. Bookmarks Page
  if (currentView === 'bookmarks') {
    return (
      <div style={styles.layout}>
        {/* Top Navbar */}
        <header style={styles.navbar}>
          <div style={styles.navBrand} onClick={() => setCurrentView('home')}>
            <i className="fa-solid fa-graduation-cap" style={{ fontSize: '22px', color: '#2563eb', marginRight: '10px' }}></i>
            <span style={styles.navTitle}>SSC Mock Portal</span>
          </div>
          <div style={styles.navActions}>
            <button onClick={() => setCurrentView('home')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-book" style={{ marginRight: '6px' }}></i> Test Library
            </button>
            <button onClick={() => setCurrentView('history')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-clock-rotate-left" style={{ marginRight: '6px' }}></i> My History
            </button>
            <button onClick={() => setCurrentView('analytics')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-chart-line" style={{ marginRight: '6px' }}></i> Analytics
            </button>
            <button onClick={logout} style={styles.logoutBtn}>
              <i className="fa-solid fa-right-from-bracket" style={{ marginRight: '6px' }}></i> Logout
            </button>
          </div>
        </header>
        <main style={styles.main}>
          <BookmarksPage onBackToLibrary={() => setCurrentView('home')} />
        </main>
      </div>
    );
  }

  // 6. Analytics & Leaderboard View
  if (currentView === 'analytics') {
    return (
      <div style={styles.layout}>
        <header style={styles.navbar}>
          <div style={styles.navBrand} onClick={() => setCurrentView('home')}>
            <i className="fa-solid fa-graduation-cap" style={{ fontSize: '22px', color: '#2563eb', marginRight: '10px' }}></i>
            <span style={styles.navTitle}>SSC Mock Portal</span>
          </div>
          <div style={styles.navActions}>
            <button onClick={() => setCurrentView('home')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-book" style={{ marginRight: '6px' }}></i> Test Library
            </button>
            <button onClick={() => setCurrentView('history')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-clock-rotate-left" style={{ marginRight: '6px' }}></i> My History
            </button>
            <button onClick={() => setCurrentView('bookmarks')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-bookmark" style={{ marginRight: '6px' }}></i> Bookmarks
            </button>
            <button onClick={logout} style={styles.logoutBtn}>
              <i className="fa-solid fa-right-from-bracket" style={{ marginRight: '6px' }}></i> Logout
            </button>
          </div>
        </header>
        <main style={styles.main}>
          <AnalyticsPage onBackToLibrary={() => setCurrentView('home')} />
        </main>
      </div>
    );
  }

  // 7. Admin Intelligence Dashboard View
  if (currentView === 'admin_dashboard' && user.role === 'admin') {
    return (
      <div style={styles.layout}>
        <header style={styles.navbar}>
          <div style={styles.navBrand} onClick={() => setCurrentView('home')}>
            <i className="fa-solid fa-graduation-cap" style={{ fontSize: '22px', color: '#2563eb', marginRight: '10px' }}></i>
            <span style={styles.navTitle}>SSC Mock Portal</span>
          </div>
          <div style={styles.navActions}>
            <button onClick={() => setCurrentView('home')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-book" style={{ marginRight: '6px' }}></i> Test Library
            </button>
            <button onClick={() => setCurrentView('admin_users')} style={styles.navBtnSecondary}>
              <i className="fa-solid fa-users-gear" style={{ marginRight: '6px' }}></i> Manage Users
            </button>
            <button onClick={logout} style={styles.logoutBtn}>
              <i className="fa-solid fa-right-from-bracket" style={{ marginRight: '6px' }}></i> Logout
            </button>
          </div>
        </header>
        <main style={styles.main}>
          <AdminDashboardPage onBack={() => setCurrentView('home')} />
        </main>
      </div>
    );
  }

  // 8. Admin User Management View
  if (currentView === 'admin_users' && user.role === 'admin') {
    return <AdminUsersPage onBack={() => setCurrentView('home')} />;
  }

  // 9. Voluntary Password Change View
  if (currentView === 'change_password') {
    return <ChangePasswordPage onCancel={() => setCurrentView('home')} />;
  }

  // Handlers for starting and resuming exams
  const handleStartTestClick = (test) => {
    setActiveTest(test);
  };

  const handleLaunchExam = async (selectedLang) => {
    if (!activeTest || startingTest) return;
    setStartingTest(true);
    try {
      const res = await fetch('/api/attempts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testId: activeTest.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to initialize exam attempt');
      }

      const newAttemptId = data.attemptId || data.attempt?.id || data.id;
      if (!newAttemptId) {
        throw new Error(data.error || 'Server did not return a valid attempt ID');
      }

      setActiveTest(null);
      setActiveAttemptId(newAttemptId);
      setActiveAttemptLang(selectedLang || data.defaultLanguage || 'en');
      setCurrentView('exam');
    } catch (err) {
      showError(`Error starting test: ${err.message}`);
    } finally {
      setStartingTest(false);
    }
  };

  const handleResumeActiveExam = () => {
    if (!inProgressAttempt) return;
    setActiveAttemptId(inProgressAttempt.id);
    setActiveAttemptLang('en');
    setCurrentView('exam');
  };

  // 7. Main Authenticated Dashboard (Library or History)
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

          <button
            onClick={() => setCurrentView(currentView === 'history' ? 'home' : 'history')}
            style={currentView === 'history' ? styles.navBtn : styles.navBtnSecondary}
            title="View Past Test Attempts and Results"
          >
            <i className="fa-solid fa-clock-rotate-left" style={{ marginRight: '6px' }}></i>
            My History
          </button>

          <button
            onClick={() => setCurrentView(currentView === 'bookmarks' ? 'home' : 'bookmarks')}
            style={currentView === 'bookmarks' ? styles.navBtn : styles.navBtnSecondary}
            title="View Bookmarked Questions"
          >
            <i className="fa-solid fa-bookmark" style={{ marginRight: '6px' }}></i>
            Bookmarks
          </button>

          <button
            onClick={() => setCurrentView(currentView === 'analytics' ? 'home' : 'analytics')}
            style={currentView === 'analytics' ? styles.navBtn : styles.navBtnSecondary}
            title="Performance Analytics and Group Leaderboard"
          >
            <i className="fa-solid fa-chart-line" style={{ marginRight: '6px' }}></i>
            Analytics
          </button>

          {user.role === 'admin' && (
            <>
              <button
                onClick={() => setCurrentView(currentView === 'admin_dashboard' ? 'home' : 'admin_dashboard')}
                style={currentView === 'admin_dashboard' ? styles.navBtn : styles.navBtnSecondary}
                title="Admin Intelligence Dashboard & CSV Exports"
              >
                <i className="fa-solid fa-gauge-high" style={{ marginRight: '6px' }}></i>
                Admin Intel
              </button>
              <button
                onClick={() => setCurrentView(currentView === 'admin_users' ? 'home' : 'admin_users')}
                style={styles.navBtn}
                title="Admin User Management"
              >
                <i className="fa-solid fa-users-gear" style={{ marginRight: '6px' }}></i>
                Manage Users
              </button>
            </>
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
        {currentView === 'history' ? (
          <AttemptsHistoryPage
            onSelectAttempt={(attId) => {
              setViewAttemptId(attId);
              setCurrentView('result');
            }}
            onBackToLibrary={() => setCurrentView('home')}
          />
        ) : (
          <>
            {/* Active Exam Resume Banner */}
            {inProgressAttempt && (
              <div style={styles.resumeBanner}>
                <div style={styles.resumeInfo}>
                  <i className="fa-solid fa-clock-rotate-left" style={{ fontSize: '24px', color: '#b45309' }}></i>
                  <div>
                    <h4 style={styles.resumeTitle}>Active Examination In Progress</h4>
                    <p style={styles.resumeDesc}>
                      You have an unfinished attempt for <strong>{inProgressAttempt.testTitle}</strong>.
                      {inProgressAttempt.secondsRemaining > 0 ? (
                        <span> ({Math.ceil(inProgressAttempt.secondsRemaining / 60)} minutes remaining)</span>
                      ) : (
                        <span> (Time expired - click to auto-finalize)</span>
                      )}
                    </p>
                  </div>
                </div>
                <button onClick={handleResumeActiveExam} style={styles.resumeBtn}>
                  <i className="fa-solid fa-play" style={{ marginRight: '6px' }}></i>
                  Resume Exam
                </button>
              </div>
            )}

            <LibraryPage
              user={user}
              onStartTest={handleStartTestClick}
            />
          </>
        )}
      </main>

      {/* Instructions Modal */}
      {activeTest && (
        <InstructionsModal
          test={activeTest}
          onStart={handleLaunchExam}
          onCancel={() => setActiveTest(null)}
        />
      )}

      {/* Global Toast Notification */}
      <Toast
        message={toast?.message}
        type={toast?.type}
        onClose={() => setToast(null)}
      />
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
  resumeBanner: {
    backgroundColor: '#fef3c7',
    border: '1px solid #fde68a',
    borderRadius: '10px',
    padding: '1rem 1.5rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '1rem',
    boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
    flexWrap: 'wrap',
  },
  resumeInfo: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
  },
  resumeTitle: {
    margin: 0,
    fontSize: '1rem',
    fontWeight: '700',
    color: '#92400e',
  },
  resumeDesc: {
    margin: '0.25rem 0 0 0',
    fontSize: '0.875rem',
    color: '#78350f',
  },
  resumeBtn: {
    backgroundColor: '#d97706',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.6rem 1.25rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    boxShadow: '0 1px 2px 0 rgba(0,0,0,0.1)',
  },
  submissionModalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    padding: '1rem',
  },
  submissionCard: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    padding: '2rem',
    maxWidth: '460px',
    width: '100%',
    textAlign: 'center',
    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
  },
  submissionIcon: {
    marginBottom: '1rem',
  },
  submissionTitle: {
    margin: '0 0 0.5rem 0',
    fontSize: '1.4rem',
    fontWeight: '700',
    color: '#111827',
  },
  submissionSubtitle: {
    margin: '0 0 1.5rem 0',
    fontSize: '0.9rem',
    color: '#6b7280',
  },
  scoreSummaryBox: {
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '1rem',
    marginBottom: '1.25rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  scoreRow: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '0.9rem',
  },
  scoreLabel: {
    color: '#64748b',
    fontWeight: '500',
  },
  scoreValue: {
    color: '#0f172a',
    fontWeight: '700',
    fontSize: '1.1rem',
  },
  returnBtn: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.75rem 1.5rem',
    fontSize: '0.95rem',
    fontWeight: '600',
    cursor: 'pointer',
    width: '100%',
  },
};
