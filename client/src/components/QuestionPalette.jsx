import React from 'react';

export default function QuestionPalette({
  sections,
  activeSectionIdx,
  currentQuestionIdx,
  responses,
  onSelectQuestion,
  userName,
  isOpenMobile,
  onCloseMobile,
}) {
  const currentSection = sections[activeSectionIdx] || sections[0];
  const questions = currentSection ? currentSection.questions : [];

  // Compute status counts for legend (current section)
  let answeredCount = 0;
  let notAnsweredCount = 0;
  let notVisitedCount = 0;
  let markedCount = 0;
  let answeredMarkedCount = 0;

  for (const q of questions) {
    const resp = responses[q.index];
    const status = resp ? resp.status : 'not_visited';
    if (status === 'answered') answeredCount++;
    else if (status === 'not_answered') notAnsweredCount++;
    else if (status === 'marked') markedCount++;
    else if (status === 'answered_marked') answeredMarkedCount++;
    else notVisitedCount++;
  }

  const getTileStyle = (qIdx) => {
    const isCurrent = qIdx === currentQuestionIdx;
    const resp = responses[qIdx];
    const status = resp ? resp.status : 'not_visited';

    let bg = 'var(--bg-subtle)';
    let text = 'var(--text-main)';
    let border = isCurrent ? '2px solid var(--accent)' : '1px solid var(--border-color)';
    let radius = '4px';

    if (status === 'answered') {
      bg = '#16a34a';
      text = '#ffffff';
      border = isCurrent ? '2px solid #14532d' : '1px solid #16a34a';
    } else if (status === 'not_answered') {
      bg = '#ea580c';
      text = '#ffffff';
      border = isCurrent ? '2px solid #7c2d12' : '1px solid #ea580c';
    } else if (status === 'marked') {
      bg = '#7c3aed';
      text = '#ffffff';
      radius = '50%';
      border = isCurrent ? '2px solid #4c1d95' : '1px solid #7c3aed';
    } else if (status === 'answered_marked') {
      bg = '#7c3aed';
      text = '#ffffff';
      radius = '50%';
      border = isCurrent ? '2px solid #4c1d95' : '1px solid #7c3aed';
    }

    return {
      backgroundColor: bg,
      color: text,
      border,
      borderRadius: radius,
      width: '36px',
      height: '36px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '0.825rem',
      fontWeight: '700',
      cursor: 'pointer',
      position: 'relative',
      boxShadow: isCurrent ? '0 0 0 2px var(--accent)' : 'none',
      transition: 'all 0.1s ease',
    };
  };

  return (
    <aside
      id="question-palette-aside"
      className={`cbt-palette-aside ${isOpenMobile ? 'cbt-palette-mobile-open' : ''}`}
      style={{ ...styles.container, ...(isOpenMobile ? styles.containerMobileOpen : styles.containerMobileClosed) }}
    >
      {/* Mobile Drawer Close Header */}
      <div style={{ ...styles.mobileHeader, display: isOpenMobile ? 'flex' : 'none' }}>
        <span style={{ fontWeight: '700', color: 'var(--text-main)' }}>Question Palette</span>
        <button id="close-palette-btn" onClick={onCloseMobile} style={styles.mobileCloseBtn} title="Close Palette">
          <i className="fa-solid fa-xmark"></i>
        </button>
      </div>

      {/* Candidate Profile Box */}
      <div style={styles.profileBox}>
        <div style={styles.avatar}>
          <i className="fa-solid fa-user" style={{ fontSize: '20px', color: 'var(--text-muted)' }}></i>
        </div>
        <div>
          <span style={styles.candidateLabel}>Candidate</span>
          <h4 style={styles.candidateName}>{userName || 'Student'}</h4>
        </div>
      </div>

      {/* Live Status Summary Legend */}
      <div style={styles.legendContainer}>
        <div style={styles.legendRow}>
          <div style={styles.legendItem}>
            <span style={{ ...styles.legendBadge, backgroundColor: '#16a34a' }}>{answeredCount}</span>
            <span>Answered</span>
          </div>
          <div style={styles.legendItem}>
            <span style={{ ...styles.legendBadge, backgroundColor: '#ea580c' }}>{notAnsweredCount}</span>
            <span>Not Answered</span>
          </div>
        </div>

        <div style={styles.legendRow}>
          <div style={styles.legendItem}>
            <span style={{ ...styles.legendBadge, backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)', border: '1px solid var(--border-color)' }}>{notVisitedCount}</span>
            <span>Not Visited</span>
          </div>
          <div style={styles.legendItem}>
            <span style={{ ...styles.legendBadge, backgroundColor: '#7c3aed' }}>{markedCount}</span>
            <span>Marked for Review</span>
          </div>
        </div>

        <div style={styles.legendItem}>
          <span style={{ ...styles.legendBadge, backgroundColor: '#7c3aed', position: 'relative' }}>
            {answeredMarkedCount}
            <span style={styles.legendDot}></span>
          </span>
          <span>Ans & Marked for Review</span>
        </div>
      </div>

      {/* Palette Section Title */}
      <div style={styles.sectionTitleRow}>
        <span style={styles.sectionTitleLabel}>Section:</span>
        <strong style={styles.sectionTitleVal}>{currentSection.name}</strong>
      </div>

      {/* Question Number Tiles */}
      <div style={styles.gridContainer}>
        <div style={styles.grid}>
          {questions.map((q) => {
            const resp = responses[q.index];
            const isAnsMarked = resp && resp.status === 'answered_marked';

            return (
              <button
                key={q.index}
                onClick={() => {
                  onSelectQuestion(q.index);
                  if (onCloseMobile) onCloseMobile();
                }}
                style={getTileStyle(q.index)}
                title={`Question ${q.index} (${resp ? resp.status : 'not visited'})`}
              >
                {q.index}
                {isAnsMarked && <span style={styles.badgeDot}></span>}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

const styles = {
  container: {
    width: '320px',
    backgroundColor: 'var(--bg-surface)',
    borderLeft: '1px solid var(--border-color)',
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    overflowY: 'auto',
    flexShrink: 0,
  },
  containerMobileOpen: {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    width: '300px',
    zIndex: 1050,
    boxShadow: '-4px 0 15px rgba(0,0,0,0.4)',
  },
  containerMobileClosed: {},
  mobileHeader: {
    display: 'none',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.75rem 1rem',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
  },
  mobileCloseBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.25rem',
    cursor: 'pointer',
    color: 'var(--text-muted)',
  },
  profileBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    padding: '1rem',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
  },
  avatar: {
    width: '42px',
    height: '42px',
    borderRadius: '50%',
    backgroundColor: 'var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  candidateLabel: {
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
  },
  candidateName: {
    fontSize: '0.95rem',
    color: 'var(--text-main)',
    margin: 0,
    fontWeight: '600',
  },
  legendContainer: {
    padding: '0.75rem 1rem',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
  },
  legendRow: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '0.5rem',
  },
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.4rem',
    flex: 1,
  },
  legendBadge: {
    width: '24px',
    height: '24px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#ffffff',
    fontWeight: '700',
    fontSize: '0.75rem',
    flexShrink: 0,
  },
  legendDot: {
    position: 'absolute',
    bottom: '-2px',
    right: '-2px',
    width: '8px',
    height: '8px',
    backgroundColor: '#16a34a',
    borderRadius: '50%',
    border: '1.5px solid #ffffff',
  },
  badgeDot: {
    position: 'absolute',
    bottom: '-2px',
    right: '-2px',
    width: '8px',
    height: '8px',
    backgroundColor: '#16a34a',
    borderRadius: '50%',
    border: '1.5px solid #ffffff',
  },
  sectionTitleRow: {
    padding: '0.6rem 1rem',
    backgroundColor: 'var(--bg-subtle)',
    borderBottom: '1px solid var(--border-color)',
    fontSize: '0.85rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  sectionTitleLabel: {
    color: 'var(--text-muted)',
  },
  sectionTitleVal: {
    color: 'var(--text-main)',
  },
  gridContainer: {
    padding: '1rem',
    flex: 1,
    overflowY: 'auto',
    backgroundColor: 'var(--bg-surface)',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(5, 1fr)',
    gap: '0.5rem',
  },
};
