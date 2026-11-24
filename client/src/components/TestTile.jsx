import React, { useState } from 'react';

export default function TestTile({
  test,
  onStart,
  onResume,
  onRetake,
  onToggleVisibility,
  onRename,
  isAdmin,
  inProgressAttemptId,
}) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitleVal, setEditTitleVal] = useState(test.title || test.displayTitle || '');
  const [savingTitle, setSavingTitle] = useState(false);

  const isAttempted = Boolean(test.badges?.attempted && test.attempt);
  const isInProgress = inProgressAttemptId && test.id === test.inProgressTestId; // or status flag

  // Status Chip determination
  let statusBadge = { label: 'New', bg: 'var(--info-subtle)', color: 'var(--info-text)' };
  if (isInProgress) {
    statusBadge = { label: 'In Progress', bg: 'var(--warning-subtle)', color: 'var(--warning-text)' };
  } else if (isAttempted) {
    const scorePct = test.attempt.scorePct !== undefined ? test.attempt.scorePct : Math.round((test.attempt.bestScore / test.attempt.maxMarks) * 100);
    statusBadge = {
      label: `Best: ${scorePct}%`,
      bg: 'var(--success-subtle)',
      color: 'var(--success-text)',
    };
  }

  const durationMin = Math.round((test.durationSeconds || 3600) / 60);

  // Language chip determination (EN, HI, EN+HI)
  let langLabel = 'EN';
  const rawLang = (test.language || '').toLowerCase();
  const rawLangs = (test.languages || '').toLowerCase();
  const isBilingual = rawLang.includes('bilingual') || (rawLangs.includes('en') && rawLangs.includes('hi'));
  if (isBilingual) {
    langLabel = 'EN+HI';
  } else if (rawLang.includes('hindi') || (rawLangs.includes('hi') && !rawLangs.includes('en'))) {
    langLabel = 'HI';
  } else {
    langLabel = 'EN';
  }

  const handleSaveTitle = async (e) => {
    e.preventDefault();
    if (!editTitleVal.trim() || editTitleVal.trim() === test.displayTitle) {
      setIsEditingTitle(false);
      return;
    }
    setSavingTitle(true);
    try {
      if (onRename) await onRename(test.id, editTitleVal.trim());
      setIsEditingTitle(false);
    } catch {
      // Handled by parent toast
    } finally {
      setSavingTitle(false);
    }
  };

  return (
    <div style={styles.tile} className="card-hover">
      {/* Top Header Row: Display Title & Status Chip */}
      <div style={styles.topRow}>
        <div style={styles.titleArea}>
          {isEditingTitle ? (
            <form onSubmit={handleSaveTitle} style={styles.inlineEditForm}>
              <input
                type="text"
                value={editTitleVal}
                onChange={(e) => setEditTitleVal(e.target.value)}
                style={styles.inlineEditInput}
                autoFocus
              />
              <button type="submit" disabled={savingTitle} style={styles.inlineEditSaveBtn}>
                <i className="fa-solid fa-check"></i>
              </button>
              <button
                type="button"
                onClick={() => setIsEditingTitle(false)}
                style={styles.inlineEditCancelBtn}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </form>
          ) : (
            <div style={styles.titleWrapper}>
              <h3 style={styles.displayTitle} title={test.displayTitle || `Mock Test ${test.displayNumber}`}>
                {test.displayTitle || `Mock Test ${test.displayNumber || 1}`}
              </h3>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsEditingTitle(true)}
                  style={styles.editTitleBtn}
                  title="Rename test (Admin only)"
                  aria-label="Rename test"
                >
                  <i className="fa-solid fa-pen" style={{ fontSize: '11px' }}></i>
                </button>
              )}
            </div>
          )}

          {/* Truncated original title underneath with full text on hover */}
          <div
            style={styles.originalTitle}
            title={test.originalTitle || test.title}
          >
            {test.originalTitle || test.title}
          </div>
        </div>

        {/* Chips Column: Sectional + Language Chips & Status Chip */}
        <div style={styles.badgeColumn}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {test.timingMode === 'sectional' && (
              <span
                className="test-sectional-chip"
                style={styles.sectionalChip}
                title="Strict sectional timing enabled"
              >
                Sectional
              </span>
            )}
            <span style={styles.langChip} title={`Language: ${langLabel}`}>
              {langLabel}
            </span>
          </div>
          <span
            style={{
              ...styles.statusChip,
              backgroundColor: statusBadge.bg,
              color: statusBadge.color,
            }}
          >
            {statusBadge.label}
          </span>
        </div>
      </div>

      {/* Subtle Badges: Missing Images & Estimated Time */}
      {(test.badges?.missingImages || test.badges?.estimatedTime || test.isHidden) && (
        <div style={styles.subtleBadgesRow}>
          {test.badges?.missingImages && (
            <span
              style={styles.subtleWarningBadge}
              title={`Contains ${test.badges.missingQuestionsCount} questions with missing images (${test.badges.missingPercentage}%)`}
            >
              <i className="fa-solid fa-image" style={{ marginRight: '4px' }}></i> Missing Images
            </span>
          )}
          {test.badges?.estimatedTime && (
            <span style={styles.subtleInfoBadge} title="Duration was estimated from question count">
              <i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i> Estimated Time
            </span>
          )}
          {test.isHidden && (
            <span style={styles.subtleHiddenBadge}>
              <i className="fa-solid fa-eye-slash" style={{ marginRight: '4px' }}></i> Hidden
            </span>
          )}
        </div>
      )}

      {/* Metrics Row: Questions / Marks / Time */}
      <div style={styles.metricsRow}>
        <div style={styles.metricItem}>
          <i className="fa-regular fa-circle-question" style={styles.metricIcon}></i>
          <span>{test.playableQuestions} Qs</span>
        </div>
        <div style={styles.metricItem}>
          <i className="fa-solid fa-star" style={styles.metricIcon}></i>
          <span>{test.playableMarks} Marks</span>
        </div>
        <div style={styles.metricItem}>
          <i className="fa-regular fa-clock" style={styles.metricIcon}></i>
          <span>{durationMin} Mins</span>
        </div>
      </div>

      {/* Primary Action Button */}
      <div style={styles.actionRow}>
        {isInProgress ? (
          <button
            type="button"
            onClick={() => onResume && onResume(test)}
            style={{ ...styles.actionBtn, ...styles.actionBtnResume }}
          >
            <i className="fa-solid fa-play" style={{ marginRight: '6px' }}></i> Resume Exam
          </button>
        ) : isAttempted ? (
          <div style={styles.splitBtnRow}>
            <button
              type="button"
              onClick={() => onRetake && onRetake(test.id)}
              style={{ ...styles.actionBtn, ...styles.actionBtnRetake }}
            >
              <i className="fa-solid fa-rotate-right" style={{ marginRight: '6px' }}></i> Retake Test
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onStart && onStart(test)}
            style={{ ...styles.actionBtn, ...styles.actionBtnStart }}
          >
            <i className="fa-solid fa-pencil" style={{ marginRight: '6px' }}></i> Start Test
          </button>
        )}

        {/* Admin visibility toggle */}
        {isAdmin && onToggleVisibility && (
          <button
            type="button"
            onClick={() => onToggleVisibility(test.id, !test.isHidden)}
            style={styles.adminActionBtn}
            title={test.isHidden ? 'Unhide for students' : 'Hide from students'}
          >
            <i className={`fa-solid fa-eye${test.isHidden ? '' : '-slash'}`}></i>
          </button>
        )}
      </div>
    </div>
  );
}

const styles = {
  tile: {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-md)',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    minHeight: '190px',
    position: 'relative',
    boxShadow: 'var(--shadow-sm)',
    transition: 'all 0.2s ease',
  },
  topRow: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '10px',
    marginBottom: '8px',
  },
  titleArea: {
    flex: 1,
    minWidth: 0,
  },
  titleWrapper: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  displayTitle: {
    margin: 0,
    fontSize: '15px',
    fontWeight: 700,
    color: 'var(--text-main)',
    letterSpacing: '-0.01em',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  editTitleBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-subtle)',
    cursor: 'pointer',
    padding: '2px 4px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineEditForm: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  inlineEditInput: {
    padding: '4px 8px',
    fontSize: '13px',
    borderRadius: '4px',
    border: '1px solid var(--accent)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    width: '140px',
  },
  inlineEditSaveBtn: {
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    border: 'none',
    borderRadius: '4px',
    padding: '4px 6px',
    cursor: 'pointer',
    fontSize: '11px',
  },
  inlineEditCancelBtn: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    border: 'none',
    borderRadius: '4px',
    padding: '4px 6px',
    cursor: 'pointer',
    fontSize: '11px',
  },
  originalTitle: {
    fontSize: '11.5px',
    color: 'var(--text-muted)',
    marginTop: '2px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    cursor: 'help',
  },
  badgeColumn: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: '4px',
    flexShrink: 0,
  },
  langChip: {
    fontSize: '10px',
    fontWeight: 700,
    padding: '2px 6px',
    borderRadius: '4px',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    border: '1px solid var(--border-color)',
    letterSpacing: '0.04em',
  },
  sectionalChip: {
    fontSize: '10px',
    fontWeight: 700,
    padding: '2px 6px',
    borderRadius: '4px',
    backgroundColor: 'var(--accent-subtle)',
    color: 'var(--accent-text)',
    border: '1px solid var(--accent)',
    letterSpacing: '0.03em',
  },
  statusChip: {
    fontSize: '11px',
    fontWeight: 600,
    padding: '3px 8px',
    borderRadius: 'var(--radius-full)',
    flexShrink: 0,
    letterSpacing: '0.02em',
  },
  subtleBadgesRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
    margin: '4px 0 8px 0',
  },
  subtleWarningBadge: {
    fontSize: '10.5px',
    fontWeight: 500,
    color: 'var(--warning-text)',
    backgroundColor: 'var(--warning-subtle)',
    padding: '2px 6px',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  subtleInfoBadge: {
    fontSize: '10.5px',
    fontWeight: 500,
    color: 'var(--info-text)',
    backgroundColor: 'var(--info-subtle)',
    padding: '2px 6px',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  subtleHiddenBadge: {
    fontSize: '10.5px',
    fontWeight: 500,
    color: 'var(--danger-text)',
    backgroundColor: 'var(--danger-subtle)',
    padding: '2px 6px',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
  },
  metricsRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '10px 0',
    borderTop: '1px solid var(--border-subtle)',
    borderBottom: '1px solid var(--border-subtle)',
    fontSize: '12px',
    color: 'var(--text-muted)',
    margin: '4px 0 12px 0',
  },
  metricItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
  },
  metricIcon: {
    fontSize: '11px',
    color: 'var(--text-subtle)',
  },
  actionRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  actionBtn: {
    flex: 1,
    padding: '8px 12px',
    borderRadius: 'var(--radius-sm)',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.15s ease',
  },
  actionBtnStart: {
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    border: 'none',
    boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
  },
  actionBtnResume: {
    backgroundColor: 'var(--warning)',
    color: '#ffffff',
    border: 'none',
  },
  actionBtnRetake: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    border: '1px solid var(--border-color)',
  },
  splitBtnRow: {
    display: 'flex',
    width: '100%',
    gap: '6px',
  },
  adminActionBtn: {
    padding: '8px 10px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '12px',
  },
};
