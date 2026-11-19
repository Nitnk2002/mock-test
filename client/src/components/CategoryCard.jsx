import React from 'react';

export default function CategoryCard({ category, onSelect }) {
  const { name, icon, description, totalTests, attemptedCount, progressPct } = category;

  return (
    <div
      style={styles.card}
      className="card-hover"
      onClick={() => onSelect && onSelect(name)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onSelect && onSelect(name)}
      aria-label={`Open category ${name}, ${totalTests} tests, ${attemptedCount} attempted`}
    >
      <div style={styles.cardHeader}>
        <div style={styles.iconWrapper}>
          <i className={`fa-solid ${icon || 'fa-folder'}`} style={styles.cardIcon}></i>
        </div>
        <span style={styles.totalBadge}>{totalTests} Tests</span>
      </div>

      <div style={styles.cardBody}>
        <h3 style={styles.categoryName}>{name}</h3>
        <p style={styles.categoryDesc}>{description}</p>
      </div>

      <div style={styles.cardFooter}>
        <div style={styles.progressTextRow}>
          <span style={styles.progressLabel}>My Progress</span>
          <span style={styles.progressValue}>
            {attemptedCount} / {totalTests} ({progressPct}%)
          </span>
        </div>
        <div style={styles.progressBarTrack} role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ ...styles.progressBarFill, width: `${Math.min(100, Math.max(0, progressPct))}%` }} />
        </div>
      </div>
    </div>
  );
}

const styles = {
  card: {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-lg)',
    padding: '24px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    minHeight: '210px',
    cursor: 'pointer',
    userSelect: 'none',
    boxShadow: 'var(--shadow-sm)',
    position: 'relative',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '16px',
  },
  iconWrapper: {
    width: '48px',
    height: '48px',
    borderRadius: '14px',
    backgroundColor: 'var(--accent-subtle)',
    color: 'var(--accent)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardIcon: {
    fontSize: '22px',
  },
  totalBadge: {
    fontSize: '12px',
    fontWeight: 600,
    color: 'var(--text-muted)',
    backgroundColor: 'var(--bg-subtle)',
    padding: '4px 10px',
    borderRadius: 'var(--radius-full)',
  },
  cardBody: {
    flex: 1,
    marginBottom: '20px',
  },
  categoryName: {
    margin: '0 0 6px 0',
    fontSize: '18px',
    fontWeight: 700,
    color: 'var(--text-main)',
    letterSpacing: '-0.01em',
  },
  categoryDesc: {
    margin: 0,
    fontSize: '13px',
    color: 'var(--text-muted)',
    lineHeight: 1.45,
  },
  cardFooter: {
    borderTop: '1px solid var(--border-subtle)',
    paddingTop: '14px',
  },
  progressTextRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '12px',
    marginBottom: '6px',
  },
  progressLabel: {
    color: 'var(--text-muted)',
    fontWeight: 500,
  },
  progressValue: {
    color: 'var(--text-main)',
    fontWeight: 600,
  },
  progressBarTrack: {
    width: '100%',
    height: '6px',
    backgroundColor: 'var(--bg-subtle)',
    borderRadius: 'var(--radius-full)',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: 'var(--accent)',
    borderRadius: 'var(--radius-full)',
    transition: 'width 0.3s ease',
  },
};
