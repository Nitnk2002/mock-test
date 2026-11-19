import React, { useEffect, useState } from 'react';
import CategoryCard from '../components/CategoryCard';

export default function HomePage({
  user,
  inProgressAttempt,
  onResumeAttempt,
  onSelectCategory,
  showError,
}) {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchCategories();
  }, []);

  const fetchCategories = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/tests/categories');
      if (!res.ok) throw new Error('Failed to load categories');
      const data = await res.json();
      setCategories(data.categories || []);
    } catch (err) {
      if (showError) showError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const displayName = user?.displayName || user?.username || 'Candidate';

  return (
    <div style={styles.container}>
      {/* Greeting Banner */}
      <div style={styles.greetingSection}>
        <div style={styles.greetingHeader}>
          <h1 style={styles.greetingTitle}>Welcome back, {displayName} 👋</h1>
          <p style={styles.greetingSubtitle}>
            Select an exam category to start practicing or continue with your pending drills.
          </p>
        </div>
      </div>

      {/* "Continue Where You Left Off" Card (if active in-progress attempt exists) */}
      {inProgressAttempt && (
        <div style={styles.resumeCard} className="card-hover">
          <div style={styles.resumeCardLeft}>
            <div style={styles.resumeIconWrapper}>
              <i className="fa-solid fa-hourglass-half" style={{ fontSize: '20px', color: '#f59e0b' }}></i>
            </div>
            <div>
              <div style={styles.resumeBadgeRow}>
                <span style={styles.resumeBadge}>In Progress Attempt</span>
                <span style={styles.resumeTimeBadge}>
                  <i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i>
                  {inProgressAttempt.secondsRemaining
                    ? `${Math.max(0, Math.round(inProgressAttempt.secondsRemaining / 60))} mins remaining`
                    : 'Active'}
                </span>
              </div>
              <h2 style={styles.resumeTestTitle}>
                {inProgressAttempt.title || `Test #${inProgressAttempt.testId}`}
              </h2>
              <div style={styles.resumeDetails}>
                <span>Started: {new Date(inProgressAttempt.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <span>•</span>
                <span>Category: {inProgressAttempt.category || 'Mock Test'}</span>
              </div>
            </div>
          </div>
          <button
            id="home-resume-exam-btn"
            type="button"
            onClick={() => onResumeAttempt && onResumeAttempt(inProgressAttempt)}
            style={styles.resumeBtn}
          >
            <i className="fa-solid fa-play" style={{ marginRight: '8px' }}></i> Resume Exam
          </button>
        </div>
      )}

      {/* Category Section Header */}
      <div style={styles.sectionHeader}>
        <div>
          <h2 style={styles.sectionTitle}>Exam Categories</h2>
          <p style={styles.sectionSubtitle}>
            Browse full-length mocks, sectional drills, and previous year papers
          </p>
        </div>
      </div>

      {/* Categories Grid */}
      {loading ? (
        <div style={styles.grid}>
          {[1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} style={styles.skeletonCard} className="skeleton" />
          ))}
        </div>
      ) : categories.length === 0 ? (
        <div style={styles.emptyState}>
          <i className="fa-regular fa-folder-open" style={{ fontSize: '40px', color: 'var(--text-subtle)', marginBottom: '12px' }}></i>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>No test categories currently available.</p>
        </div>
      ) : (
        <div style={styles.grid}>
          {categories.map((cat) => (
            <CategoryCard
              key={cat.name}
              category={cat}
              onSelect={onSelectCategory}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1440px',
    margin: '0 auto',
    padding: '32px 24px 64px',
    width: '100%',
  },
  greetingSection: {
    marginBottom: '28px',
  },
  greetingHeader: {
    maxWidth: '720px',
  },
  greetingTitle: {
    margin: '0 0 6px 0',
    fontSize: '28px',
    fontWeight: 800,
    color: 'var(--text-main)',
    letterSpacing: '-0.025em',
  },
  greetingSubtitle: {
    margin: 0,
    fontSize: '15px',
    color: 'var(--text-muted)',
    lineHeight: 1.5,
  },
  resumeCard: {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-lg)',
    padding: '20px 24px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '20px',
    marginBottom: '36px',
    boxShadow: 'var(--shadow-sm)',
    background: 'linear-gradient(to right, var(--bg-surface), var(--accent-subtle))',
    flexWrap: 'wrap',
  },
  resumeCardLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  },
  resumeIconWrapper: {
    width: '44px',
    height: '44px',
    borderRadius: '12px',
    backgroundColor: 'var(--warning-subtle)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  resumeBadgeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '4px',
  },
  resumeBadge: {
    fontSize: '11px',
    fontWeight: 700,
    textTransform: 'uppercase',
    color: 'var(--warning-text)',
    letterSpacing: '0.04em',
  },
  resumeTimeBadge: {
    fontSize: '11px',
    fontWeight: 500,
    color: 'var(--text-muted)',
    backgroundColor: 'var(--bg-subtle)',
    padding: '2px 8px',
    borderRadius: 'var(--radius-full)',
  },
  resumeTestTitle: {
    margin: '0 0 4px 0',
    fontSize: '17px',
    fontWeight: 700,
    color: 'var(--text-main)',
  },
  resumeDetails: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '12px',
    color: 'var(--text-muted)',
  },
  resumeBtn: {
    backgroundColor: 'var(--warning)',
    color: '#ffffff',
    border: 'none',
    padding: '10px 22px',
    borderRadius: 'var(--radius-sm)',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    boxShadow: '0 2px 4px rgba(245, 158, 11, 0.3)',
    flexShrink: 0,
  },
  sectionHeader: {
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: '20px',
  },
  sectionTitle: {
    margin: '0 0 4px 0',
    fontSize: '20px',
    fontWeight: 700,
    color: 'var(--text-main)',
    letterSpacing: '-0.015em',
  },
  sectionSubtitle: {
    margin: 0,
    fontSize: '13.5px',
    color: 'var(--text-muted)',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '20px',
  },
  skeletonCard: {
    height: '210px',
    borderRadius: 'var(--radius-lg)',
  },
  emptyState: {
    padding: '48px 24px',
    textAlign: 'center',
    backgroundColor: 'var(--bg-surface)',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-color)',
  },
};
