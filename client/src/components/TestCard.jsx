import React, { useState } from 'react';

export default function TestCard({ test, isAdmin, onVisibilityToggle, onStartTest }) {
  const [updating, setUpdating] = useState(false);

  const formatDuration = (seconds) => {
    if (!seconds) return 'Untimed';
    const mins = Math.round(seconds / 60);
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
    }
    return `${mins} mins`;
  };

  const handleToggle = async (e) => {
    e.stopPropagation();
    if (updating) return;
    setUpdating(true);
    try {
      await onVisibilityToggle(test.id, !test.isHidden);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div style={{ ...styles.card, opacity: test.isHidden ? 0.75 : 1 }}>
      {/* Top Header: Category and Badges */}
      <div style={styles.cardHeader}>
        <span style={styles.categoryBadge}>{test.category}</span>
        <div style={styles.headerRight}>
          {test.testType && (
            <span style={styles.typeBadge}>
              {test.testType.replace('_', ' ')}
            </span>
          )}
          {test.isHidden && (
            <span style={styles.hiddenBadge}>
              <i className="fa-solid fa-eye-slash" style={{ marginRight: '4px' }}></i>
              Hidden
            </span>
          )}
        </div>
      </div>

      {/* Title */}
      <h3 style={styles.title} title={test.title}>
        {test.title}
      </h3>

      {/* Meta Specs: Playable Questions & Marks */}
      <div style={styles.metaRow}>
        <div style={styles.metaItem}>
          <i className="fa-regular fa-circle-question" style={styles.metaIcon}></i>
          <span><strong>{test.playableQuestions}</strong> Qs</span>
        </div>
        <div style={styles.metaItem}>
          <i className="fa-solid fa-award" style={styles.metaIcon}></i>
          <span><strong>{test.playableMarks}</strong> Marks</span>
        </div>
        <div style={styles.metaItem}>
          <i className="fa-regular fa-clock" style={styles.metaIcon}></i>
          <span>{formatDuration(test.durationSeconds)}</span>
        </div>
      </div>

      {/* Badges Bar */}
      <div style={styles.badgesBar}>
        {/* Missing Images Badge */}
        {test.badges.missingImages && (
          <span
            style={styles.missingBadge}
            title={`${test.badges.missingQuestionsCount} questions missing original diagrams`}
          >
            <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: '4px' }}></i>
            Contains Missing Images ({test.badges.missingPercentage}%)
          </span>
        )}

        {/* Estimated Time Badge */}
        {test.badges.estimatedTime && (
          <span style={styles.estimatedBadge} title="Duration was estimated from question count">
            <i className="fa-solid fa-stopwatch" style={{ marginRight: '4px' }}></i>
            Estimated time
          </span>
        )}

        {/* User Attempt Status Badge */}
        {test.badges.attempted && test.attempt ? (
          <span style={styles.attemptedBadge}>
            <i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }}></i>
            Best: {test.attempt.bestScore}/{test.attempt.maxMarks} ({test.attempt.scorePct}%)
          </span>
        ) : (
          <span style={styles.unattemptedBadge}>
            Not attempted
          </span>
        )}
      </div>

      {/* Footer Actions */}
      <div style={styles.footer}>
        <button
          onClick={() => onStartTest && onStartTest(test)}
          style={styles.startBtn}
        >
          <i className="fa-solid fa-play" style={{ marginRight: '6px' }}></i>
          {test.badges.attempted ? 'Retake Test' : 'Start Test'}
        </button>

        {isAdmin && (
          <button
            onClick={handleToggle}
            style={test.isHidden ? styles.unhideBtn : styles.hideBtn}
            disabled={updating}
            title={test.isHidden ? 'Unhide test for students' : 'Hide test from students'}
          >
            <i className={test.isHidden ? "fa-solid fa-eye" : "fa-solid fa-eye-slash"}></i>
            <span style={{ marginLeft: '4px' }}>{test.isHidden ? 'Unhide' : 'Hide'}</span>
          </button>
        )}
      </div>
    </div>
  );
}

const styles = {
  card: {
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    border: '1px solid #e8e6dc',
    boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05)',
    padding: '1.25rem',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    transition: 'transform 0.15s ease, box-shadow 0.15s ease',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '0.75rem',
  },
  categoryBadge: {
    backgroundColor: '#fbeee8',
    color: '#b5573a',
    fontSize: '0.75rem',
    fontWeight: '600',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    textTransform: 'uppercase',
    letterSpacing: '0.025em',
  },
  headerRight: {
    display: 'flex',
    gap: '0.35rem',
  },
  typeBadge: {
    backgroundColor: '#f0eee6',
    color: '#5c5a52',
    fontSize: '0.75rem',
    fontWeight: '500',
    padding: '0.2rem 0.45rem',
    borderRadius: '4px',
    textTransform: 'capitalize',
  },
  hiddenBadge: {
    backgroundColor: '#fee2e2',
    color: '#dc2626',
    fontSize: '0.75rem',
    fontWeight: '600',
    padding: '0.2rem 0.45rem',
    borderRadius: '4px',
  },
  title: {
    fontSize: '1rem',
    fontWeight: '600',
    color: '#1f1e1d',
    margin: '0 0 0.875rem 0',
    lineHeight: '1.4',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    height: '2.8em',
  },
  metaRow: {
    display: 'flex',
    justifyContent: 'space-between',
    backgroundColor: '#faf9f5',
    padding: '0.5rem 0.75rem',
    borderRadius: '6px',
    marginBottom: '0.875rem',
    fontSize: '0.85rem',
    color: '#5c5a52',
  },
  metaItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
  },
  metaIcon: {
    color: '#6f6c63',
    fontSize: '14px',
  },
  badgesBar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.35rem',
    marginBottom: '1rem',
    minHeight: '26px',
  },
  missingBadge: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    border: '1px solid #fecaca',
    fontSize: '0.725rem',
    fontWeight: '500',
    padding: '0.15rem 0.4rem',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  estimatedBadge: {
    backgroundColor: '#f0fdf4',
    color: '#166534',
    border: '1px solid #bbf7d0',
    fontSize: '0.725rem',
    fontWeight: '500',
    padding: '0.15rem 0.4rem',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  attemptedBadge: {
    backgroundColor: '#ecfdf5',
    color: '#059669',
    fontSize: '0.725rem',
    fontWeight: '600',
    padding: '0.15rem 0.4rem',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  unattemptedBadge: {
    backgroundColor: '#f0eee6',
    color: '#6f6c63',
    fontSize: '0.725rem',
    padding: '0.15rem 0.4rem',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  footer: {
    display: 'flex',
    gap: '0.5rem',
    marginTop: 'auto',
  },
  startBtn: {
    flex: 1,
    backgroundColor: '#c96442',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.55rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'background-color 0.15s ease',
  },
  hideBtn: {
    backgroundColor: '#f0eee6',
    color: '#6f6c63',
    border: '1px solid #d6d3c6',
    borderRadius: '6px',
    padding: '0.55rem 0.75rem',
    fontSize: '0.8rem',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  unhideBtn: {
    backgroundColor: '#f5dcd0',
    color: '#9a4a31',
    border: '1px solid #bfdbfe',
    borderRadius: '6px',
    padding: '0.55rem 0.75rem',
    fontSize: '0.8rem',
    fontWeight: '500',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
};
