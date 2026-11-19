import React, { useEffect, useState, useCallback } from 'react';
import TestTile from '../components/TestTile';

export default function TestGridPage({
  category,
  groupFilter, // { type, subject, topic, label }
  searchQuery,
  onStartTest,
  onResumeTest,
  onRetakeTest,
  isAdmin,
  inProgressAttempt,
  showError,
  showSuccess,
}) {
  const [tests, setTests] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 24, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [progressFilter, setProgressFilter] = useState('all'); // 'all' | 'not_attempted' | 'attempted' | 'in_progress'
  const [sortBy, setSortBy] = useState('number'); // 'number' | 'title' | 'newest' | 'most_questions'

  const fetchTests = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', page);
      params.set('limit', 24);

      if (category) params.set('category', category);
      if (groupFilter?.type) params.set('test_type', groupFilter.type);
      if (groupFilter?.subject) params.set('subject', groupFilter.subject);
      if (groupFilter?.topic) params.set('topic', groupFilter.topic);

      if (searchQuery && searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }

      if (progressFilter === 'attempted') {
        params.set('attempted', 'true');
      } else if (progressFilter === 'not_attempted') {
        params.set('attempted', 'false');
      }

      if (sortBy === 'title') {
        params.set('sort', 'title');
      } else if (sortBy === 'newest') {
        params.set('sort', 'newest');
      } else if (sortBy === 'most_questions') {
        params.set('sort', 'most_questions');
      }

      const res = await fetch(`/api/tests?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to load mock tests');
      const data = await res.json();

      let fetched = data.tests || [];
      if (progressFilter === 'in_progress' && inProgressAttempt) {
        fetched = fetched.filter((t) => t.id === inProgressAttempt.testId);
      }

      setTests(fetched);
      setPagination(data.pagination || { page: 1, limit: 24, total: 0, totalPages: 1 });
    } catch (err) {
      if (showError) showError(err.message);
    } finally {
      setLoading(false);
    }
  }, [category, groupFilter, searchQuery, progressFilter, sortBy, inProgressAttempt, showError]);

  useEffect(() => {
    fetchTests(1);
  }, [fetchTests]);

  const handleToggleVisibility = async (testId, newHidden) => {
    try {
      const res = await fetch(`/api/tests/${testId}/visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isHidden: newHidden }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update visibility');
      if (showSuccess) showSuccess(data.message);
      setTests((prev) =>
        prev.map((t) => (t.id === testId ? { ...t, isHidden: newHidden } : t))
      );
    } catch (err) {
      if (showError) showError(err.message);
    }
  };

  const handleRenameTest = async (testId, newTitle) => {
    try {
      const res = await fetch(`/api/tests/${testId}/title`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTitle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to rename test');
      if (showSuccess) showSuccess(`Renamed to "${newTitle}"`);
      setTests((prev) =>
        prev.map((t) => (t.id === testId ? { ...t, displayTitle: newTitle, title: newTitle } : t))
      );
    } catch (err) {
      if (showError) showError(err.message);
      throw err;
    }
  };

  const currentLabel = groupFilter?.label || category || 'All Tests';

  return (
    <div style={styles.container}>
      {/* Top Filter & Toolbar Bar */}
      <div style={styles.toolbar}>
        <div style={styles.toolbarLeft}>
          <h1 style={styles.heading}>{currentLabel}</h1>
          <span style={styles.totalBadge}>{pagination.total} Available</span>
        </div>

        <div style={styles.toolbarRight}>
          {/* My Progress Filter Pills */}
          <div style={styles.filterPills} role="radiogroup" aria-label="Progress filter">
            <button
              type="button"
              onClick={() => setProgressFilter('all')}
              style={progressFilter === 'all' ? styles.filterPillActive : styles.filterPill}
              aria-checked={progressFilter === 'all'}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setProgressFilter('not_attempted')}
              style={progressFilter === 'not_attempted' ? styles.filterPillActive : styles.filterPill}
              aria-checked={progressFilter === 'not_attempted'}
            >
              Not Attempted
            </button>
            <button
              type="button"
              onClick={() => setProgressFilter('attempted')}
              style={progressFilter === 'attempted' ? styles.filterPillActive : styles.filterPill}
              aria-checked={progressFilter === 'attempted'}
            >
              Attempted
            </button>
            {inProgressAttempt && (
              <button
                type="button"
                onClick={() => setProgressFilter('in_progress')}
                style={progressFilter === 'in_progress' ? styles.filterPillActive : styles.filterPill}
                aria-checked={progressFilter === 'in_progress'}
              >
                In Progress
              </button>
            )}
          </div>

          {/* Sort Selector */}
          <div style={styles.sortWrapper}>
            <span style={styles.sortLabel}>Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              style={styles.sortSelect}
              aria-label="Sort tests"
            >
              <option value="number">Mock Number (Default)</option>
              <option value="title">Title (A-Z)</option>
              <option value="newest">Recently Added</option>
              <option value="most_questions">Most Questions</option>
            </select>
          </div>
        </div>
      </div>

      {/* Grid of Compact Numbered Tiles */}
      {loading ? (
        <div style={styles.grid}>
          {[...Array(8)].map((_, i) => (
            <div key={i} style={styles.skeletonTile} className="skeleton" />
          ))}
        </div>
      ) : tests.length === 0 ? (
        <div style={styles.emptyState}>
          <i className="fa-regular fa-clipboard" style={{ fontSize: '42px', color: 'var(--text-subtle)', marginBottom: '14px' }}></i>
          <h3 style={{ margin: '0 0 6px 0', fontSize: '17px', color: 'var(--text-main)' }}>No matching tests found</h3>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
            Try clearing the search query or adjusting your progress filter.
          </p>
        </div>
      ) : (
        <div style={styles.grid}>
          {tests.map((test) => (
            <TestTile
              key={test.id}
              test={test}
              onStart={onStartTest}
              onResume={onResumeTest}
              onRetake={onRetakeTest}
              onToggleVisibility={handleToggleVisibility}
              onRename={handleRenameTest}
              isAdmin={isAdmin}
              inProgressAttemptId={inProgressAttempt?.id}
            />
          ))}
        </div>
      )}

      {/* Pagination Footer */}
      {pagination.totalPages > 1 && (
        <div style={styles.paginationRow}>
          <button
            type="button"
            disabled={pagination.page <= 1 || loading}
            onClick={() => fetchTests(pagination.page - 1)}
            style={pagination.page <= 1 ? styles.pageBtnDisabled : styles.pageBtn}
            aria-label="Previous page"
          >
            <i className="fa-solid fa-chevron-left" style={{ marginRight: '6px' }}></i> Previous
          </button>
          <span style={styles.pageInfo}>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages || loading}
            onClick={() => fetchTests(pagination.page + 1)}
            style={pagination.page >= pagination.totalPages ? styles.pageBtnDisabled : styles.pageBtn}
            aria-label="Next page"
          >
            Next <i className="fa-solid fa-chevron-right" style={{ marginLeft: '6px' }}></i>
          </button>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1440px',
    margin: '0 auto',
    padding: '28px 24px 64px',
    width: '100%',
  },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '16px',
    marginBottom: '24px',
    paddingBottom: '16px',
    borderBottom: '1px solid var(--border-color)',
  },
  toolbarLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  heading: {
    margin: 0,
    fontSize: '22px',
    fontWeight: 800,
    color: 'var(--text-main)',
    letterSpacing: '-0.02em',
  },
  totalBadge: {
    fontSize: '12px',
    fontWeight: 600,
    color: 'var(--text-muted)',
    backgroundColor: 'var(--bg-subtle)',
    padding: '3px 10px',
    borderRadius: 'var(--radius-full)',
  },
  toolbarRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    flexWrap: 'wrap',
  },
  filterPills: {
    display: 'flex',
    alignItems: 'center',
    backgroundColor: 'var(--bg-subtle)',
    padding: '3px',
    borderRadius: 'var(--radius-full)',
    gap: '2px',
  },
  filterPill: {
    background: 'none',
    border: 'none',
    padding: '5px 12px',
    borderRadius: 'var(--radius-full)',
    fontSize: '12px',
    fontWeight: 500,
    color: 'var(--text-muted)',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  filterPillActive: {
    backgroundColor: 'var(--bg-surface)',
    border: 'none',
    padding: '5px 12px',
    borderRadius: 'var(--radius-full)',
    fontSize: '12px',
    fontWeight: 600,
    color: 'var(--accent)',
    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.06)',
    cursor: 'default',
  },
  sortWrapper: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  sortLabel: {
    fontSize: '12.5px',
    color: 'var(--text-muted)',
    fontWeight: 500,
  },
  sortSelect: {
    padding: '6px 12px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '12.5px',
    outline: 'none',
    cursor: 'pointer',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
    gap: '18px',
  },
  skeletonTile: {
    height: '190px',
    borderRadius: 'var(--radius-md)',
  },
  emptyState: {
    padding: '64px 24px',
    textAlign: 'center',
    backgroundColor: 'var(--bg-surface)',
    borderRadius: 'var(--radius-lg)',
    border: '1px solid var(--border-color)',
  },
  paginationRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    marginTop: '36px',
    paddingTop: '20px',
    borderTop: '1px solid var(--border-color)',
  },
  pageBtn: {
    padding: '8px 16px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '13px',
    fontWeight: 500,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  pageBtnDisabled: {
    padding: '8px 16px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-subtle)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-subtle)',
    fontSize: '13px',
    fontWeight: 500,
    cursor: 'not-allowed',
    display: 'inline-flex',
    alignItems: 'center',
  },
  pageInfo: {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-muted)',
  },
};
