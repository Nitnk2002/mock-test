import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import LoginPage from './pages/LoginPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
const AdminUsersPage = lazy(() => import('./pages/AdminUsersPage'));
import HomePage from './pages/HomePage';
import CategoryPage from './pages/CategoryPage';
import TestGridPage from './pages/TestGridPage';
import InstructionsModal from './components/InstructionsModal';
const ExamPage = lazy(() => import('./pages/ExamPage'));
const ResultPage = lazy(() => import('./pages/ResultPage'));
const AttemptsHistoryPage = lazy(() => import('./pages/AttemptsHistoryPage'));
const BookmarksPage = lazy(() => import('./pages/BookmarksPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const AdminSectionalTimingPage = lazy(() => import('./pages/AdminSectionalTimingPage'));
import Navbar from './components/Navbar';
import Toast from './components/Toast';

function AppContent() {
  const { user, loading, logout } = useAuth();

  // Active exam attempt (for refresh-resume)
  const [activeAttemptId, setActiveAttemptId] = useState(() => {
    try {
      const saved = sessionStorage.getItem('active_attempt_id');
      return saved ? Number(saved) : null;
    } catch {
      return null;
    }
  });

  // Current view: 'home' | 'category' | 'grid' | 'exam' | 'result' | 'history' | 'bookmarks' | 'analytics' | 'admin_dashboard' | 'admin_users' | 'change_password'
  const [currentView, setCurrentView] = useState(() => {
    try {
      const saved = sessionStorage.getItem('active_attempt_id');
      return saved ? 'exam' : 'home';
    } catch {
      return 'home';
    }
  });

  // Navigation hierarchy state
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState(null); // { type, subject, topic, label }
  const [globalSearch, setGlobalSearch] = useState('');

  // Exam launch & result state
  const [activeTest, setActiveTest] = useState(null);
  const [viewAttemptId, setViewAttemptId] = useState(null);
  const [activeAttemptLang, setActiveAttemptLang] = useState('en');
  const [inProgressAttempt, setInProgressAttempt] = useState(null);
  const [startingTest, setStartingTest] = useState(false);
  const [toast, setToast] = useState(null);

  const showError = (message) => setToast({ message, type: 'error' });
  const showSuccess = (message) => setToast({ message, type: 'success' });

  // Query server for in-progress attempt on mount or returning to home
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
    if (user && !user.mustChangePassword && (currentView === 'home' || currentView === 'category' || currentView === 'grid')) {
      fetchActiveAttempt();
    }
  }, [user, currentView]);

  // Global search transition
  const handleGlobalSearchChange = (query) => {
    setGlobalSearch(query);
    if (query.trim() && currentView !== 'grid') {
      setCurrentView('grid');
    }
  };

  // Breadcrumb generation
  const getBreadcrumbs = () => {
    if (currentView === 'home') return [];

    if (currentView === 'category') {
      return [{ label: selectedCategory || 'Category', target: 'category' }];
    }

    if (currentView === 'grid') {
      const crumbs = [];
      if (selectedCategory) {
        crumbs.push({ label: selectedCategory, target: 'category' });
      }
      crumbs.push({
        label: globalSearch.trim() ? `Search: "${globalSearch.trim()}"` : (selectedGroup?.label || 'Mock Tests'),
        target: 'grid',
      });
      return crumbs;
    }

    if (currentView === 'history') return [{ label: 'My Attempt History', target: 'history' }];
    if (currentView === 'bookmarks') return [{ label: 'Question Bookmarks', target: 'bookmarks' }];
    if (currentView === 'analytics') return [{ label: 'Performance Analytics', target: 'analytics' }];
    if (currentView === 'admin_dashboard') return [{ label: 'Admin Intelligence', target: 'admin_dashboard' }];
    if (currentView === 'admin_users') return [{ label: 'User Management', target: 'admin_users' }];
    if (currentView === 'change_password') return [{ label: 'Change Password', target: 'change_password' }];
    if (currentView === 'result') return [{ label: 'Scorecard & Review', target: 'result' }];

    return [];
  };

  const handleNavigateBreadcrumb = (target) => {
    if (target === 'home') {
      setSelectedCategory(null);
      setSelectedGroup(null);
      setGlobalSearch('');
      setCurrentView('home');
    } else if (target === 'category') {
      setSelectedGroup(null);
      setGlobalSearch('');
      setCurrentView('category');
    } else if (target === 'grid') {
      setCurrentView('grid');
    }
  };

  const handleSelectCategory = (catName) => {
    setSelectedCategory(catName);
    setSelectedGroup(null);
    setCurrentView('category');
  };

  const handleSelectGroup = (group) => {
    setSelectedGroup(group);
    setCurrentView('grid');
  };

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

  const handleRetakeTest = async (testId) => {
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
  };

  const handleResumeAttempt = (attempt) => {
    const attId = attempt.attemptId || attempt.id;
    if (!attId) return;
    setActiveAttemptId(attId);
    setActiveAttemptLang('en');
    setCurrentView('exam');
  };

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '32px', color: 'var(--accent)' }}></i>
        <p style={{ marginTop: '1rem', color: 'var(--text-muted)' }}>Loading portal...</p>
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

  // 3. In-Progress Exam Mode (Full screen CBT environment, outer navbar hidden)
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
      <div style={styles.viewLayout}>
        <Navbar
          breadcrumbs={getBreadcrumbs()}
          onNavigateBreadcrumb={handleNavigateBreadcrumb}
          showSearch={false}
          currentView={currentView}
          onNavigateView={(v) => setCurrentView(v)}
        />
        <ResultPage
          attemptId={viewAttemptId}
          onBackToLibrary={() => {
            setViewAttemptId(null);
            setCurrentView('home');
            fetchActiveAttempt();
          }}
          onRetakeTest={handleRetakeTest}
        />
        <Toast message={toast?.message} type={toast?.type} onClose={() => setToast(null)} />
      </div>
    );
  }

  // 5. App Main Views (wrapped with common Navbar)
  return (
    <div style={styles.viewLayout}>
      <Navbar
        breadcrumbs={getBreadcrumbs()}
        onNavigateBreadcrumb={handleNavigateBreadcrumb}
        searchQuery={globalSearch}
        onSearchChange={handleGlobalSearchChange}
        showSearch={true}
        currentView={currentView}
        onNavigateView={(v) => {
          if (v === 'home') {
            setSelectedCategory(null);
            setSelectedGroup(null);
            setGlobalSearch('');
          }
          setCurrentView(v);
        }}
      />

      <main style={styles.mainContent}>
        {currentView === 'home' && (
          <HomePage
            user={user}
            inProgressAttempt={inProgressAttempt}
            onResumeAttempt={handleResumeAttempt}
            onSelectCategory={handleSelectCategory}
            showError={showError}
          />
        )}

        {currentView === 'category' && (
          <CategoryPage
            categoryName={selectedCategory}
            onSelectGroup={handleSelectGroup}
            showError={showError}
          />
        )}

        {currentView === 'grid' && (
          <TestGridPage
            category={selectedCategory}
            groupFilter={selectedGroup}
            searchQuery={globalSearch}
            onStartTest={handleStartTestClick}
            onResumeTest={handleResumeAttempt}
            onRetakeTest={handleRetakeTest}
            isAdmin={user.role === 'admin'}
            inProgressAttempt={inProgressAttempt}
            showError={showError}
            showSuccess={showSuccess}
          />
        )}

        {currentView === 'history' && (
          <AttemptsHistoryPage
            onSelectAttempt={(attId) => {
              setViewAttemptId(attId);
              setCurrentView('result');
            }}
            onResumeAttempt={handleResumeAttempt}
            onBackToLibrary={() => setCurrentView('home')}
          />
        )}

        {currentView === 'bookmarks' && (
          <BookmarksPage onBackToLibrary={() => setCurrentView('home')} />
        )}

        {currentView === 'analytics' && (
          <AnalyticsPage onBackToLibrary={() => setCurrentView('home')} />
        )}

        {currentView === 'admin_dashboard' && user.role === 'admin' && (
          <AdminDashboardPage onBack={() => setCurrentView('home')} />
        )}

        {currentView === 'admin_users' && user.role === 'admin' && (
          <AdminUsersPage onBack={() => setCurrentView('home')} />
        )}

        {currentView === 'admin_sectional' && user.role === 'admin' && (
          <AdminSectionalTimingPage
            onBack={() => setCurrentView('home')}
            showSuccess={showSuccess}
            showError={showError}
          />
        )}

        {currentView === 'change_password' && (
          <ChangePasswordPage onCancel={() => setCurrentView('home')} />
        )}
      </main>

      {/* Instructions Modal before starting an exam */}
      {activeTest && (
        <InstructionsModal
          test={activeTest}
          onStart={handleLaunchExam}
          onCancel={() => setActiveTest(null)}
        />
      )}

      {/* Toast Notification Container */}
      <Toast message={toast?.message} type={toast?.type} onClose={() => setToast(null)} />
    </div>
  );
}

const styles = {
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100vh',
    backgroundColor: 'var(--bg-app)',
  },
  viewLayout: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'var(--bg-app)',
  },
  mainContent: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
  },
};

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <Suspense fallback={<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', color: 'var(--text-muted)' }}><i className="fa-solid fa-spinner fa-spin" style={{ fontSize: 28, color: 'var(--accent)' }}></i></div>}>
          <AppContent />
        </Suspense>
      </ThemeProvider>
    </AuthProvider>
  );
}
