import React, { useState, useEffect } from 'react';

export default function InstructionsModal({ test, onStart, onCancel }) {
  const [agreed, setAgreed] = useState(false);
  const [secInfo, setSecInfo] = useState(null);

  useEffect(() => {
    let alive = true;
    if (!test?.id) return;
    fetch(`/api/tests/${encodeURIComponent(test.id)}/sections`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setSecInfo(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [test?.id]);

  const isSectional = (secInfo?.timingMode || test.timingMode) === 'sectional';

  const formatSecDuration = (secs) => {
    if (!secs) return '-';
    if (secs % 60 === 0) return `${secs / 60} mins`;
    if (secs < 60) return `${secs} secs`;
    return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  };

  // Derive languages and bilingual status
  let parsedLangs = [];
  try {
    parsedLangs = typeof test.languages === 'string' ? JSON.parse(test.languages) : (test.languages || []);
  } catch {
    parsedLangs = [];
  }
  if (!parsedLangs.length && test.language) {
    parsedLangs = [test.language.toLowerCase().includes('hindi') ? 'hi' : 'en'];
  }
  if (!parsedLangs.length) {
    const titleLower = (test.title || '').toLowerCase();
    if (titleLower.includes(' hn ') || titleLower.includes('hindi') || titleLower.includes('_hn') || titleLower.includes('-hn')) {
      parsedLangs = ['hi'];
    } else {
      parsedLangs = ['en'];
    }
  }

  const isBilingual = parsedLangs.includes('en') && parsedLangs.includes('hi');
  const initialDefaultLang = parsedLangs.includes('en') ? 'en' : 'hi';
  const [selectedLang, setSelectedLang] = useState(initialDefaultLang);

  const formatDuration = (seconds) => {
    if (!seconds) return 'Untimed';
    return `${Math.round(seconds / 60)} minutes`;
  };

  return (
    <div style={styles.overlay}>
      <div style={styles.modal}>
        {/* Header */}
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <i className="fa-solid fa-file-signature" style={{ fontSize: '22px', color: '#b5573a' }}></i>
            <h2 style={styles.title}>Examination Instructions</h2>
          </div>
          <button onClick={onCancel} style={styles.closeBtn}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Test Info Header */}
        <div style={styles.testMeta}>
          <div>
            <span style={styles.metaLabel}>Test Name:</span>
            <strong style={styles.metaVal}>{test.title}</strong>
          </div>
          <div style={styles.metaRow}>
            <span><strong>Total Questions:</strong> {test.playableQuestions}</span>
            <span><strong>Total Marks:</strong> {test.playableMarks}</span>
            <span><strong>Duration:</strong> {formatDuration(test.durationSeconds)}</span>
          </div>
        </div>

        {/* Instructions Body */}
        <div style={styles.content}>
          {isSectional && (
            <div id="sectional-instructions-box" style={styles.sectionalBox}>
              <div style={styles.sectionalBoxTitle}>
                <i className="fa-solid fa-stopwatch" style={{ marginRight: '8px' }}></i>
                Sectional Timed Examination
              </div>
              <p style={{ margin: '0.35rem 0 0.65rem 0', fontSize: '0.85rem', color: 'var(--text-main)' }}>
                This test uses strict <strong>sectional timing</strong>. Each section has a separate countdown timer and unlocks sequentially.
              </p>
              {secInfo?.sections?.length > 0 && (
                <table id="sectional-sections-table" style={styles.secTable}>
                  <thead>
                    <tr>
                      <th style={styles.secTh}>#</th>
                      <th style={styles.secTh}>Section</th>
                      <th style={styles.secThNum}>Questions</th>
                      <th style={styles.secThNum}>Time Limit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {secInfo.sections.map((s, idx) => (
                      <tr key={s.name} style={styles.secTr}>
                        <td style={styles.secTd}>{idx + 1}</td>
                        <td style={styles.secTd}><strong>{s.name}</strong></td>
                        <td style={styles.secTdNum}>{s.questionCount ?? '-'}</td>
                        <td style={styles.secTdNum}><strong>{formatSecDuration(s.durationSeconds)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <ul style={{ ...styles.list, marginTop: '0.5rem' }}>
                <li>Only the current active section is open; other sections remain locked until reached.</li>
                <li>When a section&apos;s time ends, your selected answer is saved automatically and the exam moves to the next section.</li>
                <li>Using &quot;Submit Section&quot; advances early without carrying over unused time.</li>
                <li><strong>Switching back to a completed or previous section is not allowed.</strong></li>
              </ul>
            </div>
          )}

          <h4 style={styles.sectionHeading}>General Instructions:</h4>
          <ol style={styles.list}>
            <li>The clock will be set at the server. The countdown timer in the top right corner of the screen will display the remaining time available for you to complete the examination.</li>
            <li>When the timer reaches zero, the examination will end by itself. You will not be required to end or submit your examination.</li>
            <li>The Question Palette displayed on the right side of the screen will show the status of each question using one of the following symbols:</li>
          </ol>

          {/* Palette Legend */}
          <div style={styles.legendGrid}>
            <div style={styles.legendItem}>
              <span style={{ ...styles.legendBadge, backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)', border: '1px solid var(--border-color)' }}>01</span>
              <span>You have not visited the question yet.</span>
            </div>
            <div style={styles.legendItem}>
              <span style={{ ...styles.legendBadge, backgroundColor: '#c2410c', color: '#ffffff' }}>02</span>
              <span>You have not answered the question.</span>
            </div>
            <div style={styles.legendItem}>
              <span style={{ ...styles.legendBadge, backgroundColor: '#15803d', color: '#ffffff' }}>03</span>
              <span>You have answered the question.</span>
            </div>
            <div style={styles.legendItem}>
              <span style={{ ...styles.legendBadge, backgroundColor: '#6d28d9', color: '#ffffff' }}>04</span>
              <span>You have NOT answered the question, but have marked the question for review.</span>
            </div>
            <div style={styles.legendItem}>
              <span style={{ ...styles.legendBadge, backgroundColor: '#6d28d9', color: '#ffffff', position: 'relative' }}>
                05
                <span style={styles.legendDot}></span>
              </span>
              <span>The question is answered and marked for review (will be evaluated).</span>
            </div>
          </div>

          <h4 style={styles.sectionHeading}>Navigating to a Question:</h4>
          <ul style={styles.list}>
            <li>Click on the question number in the Question Palette to go directly to that question.</li>
            <li>Click on <strong>Save & Next</strong> to save your answer for the current question and then go to the next question.</li>
            <li>Click on <strong>Mark for Review & Next</strong> to save your answer (if selected) or mark it for review, and then go to the next question.</li>
          </ul>

          <h4 style={styles.sectionHeading}>Marking Scheme:</h4>
          <p style={{ margin: '0.25rem 0 1rem 0', fontSize: '0.875rem', color: 'var(--text-muted, #5c5a52)' }}>
            Questions carry <strong>+{test.marks_per_question || 2}</strong> marks for correct response and <strong>-{test.negative_marks_per_question || 0.5}</strong> marks for incorrect response. Unattempted questions carry zero marks.
          </p>
        </div>

        {/* Footer Declaration & Action */}
        <div style={styles.footer}>
          <div style={styles.langSelectRow}>
            {isBilingual ? (
              <>
                <label htmlFor="instruction-lang-select" style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-main, #3d3b36)' }}>
                  Choose your default language:
                </label>
                <select
                  id="instruction-lang-select"
                  value={selectedLang}
                  onChange={(e) => setSelectedLang(e.target.value)}
                  style={styles.langSelect}
                >
                  <option value="en">English</option>
                  <option value="hi">Hindi (हिंदी)</option>
                </select>
              </>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem' }}>
                <span style={{ fontWeight: '600', color: 'var(--text-muted, #5c5a52)' }}>Test Language:</span>
                <span style={{ backgroundColor: 'var(--accent-subtle, #fbeee8)', color: 'var(--accent-text, #b5573a)', padding: '0.2rem 0.55rem', borderRadius: '4px', fontWeight: '600' }}>
                  {initialDefaultLang === 'hi' ? 'Hindi (हिंदी)' : 'English'}
                </span>
              </div>
            )}
          </div>

          <label style={styles.checkboxLabel} htmlFor="instruction-agree-checkbox">
            <input
              id="instruction-agree-checkbox"
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              style={{ width: '18px', height: '18px', cursor: 'pointer', flexShrink: 0 }}
            />
            <span style={{ fontSize: '0.85rem', color: 'var(--text-main, #2b2a27)' }}>
              I have read and understood all the instructions. I understand that my test will be submitted automatically when time expires.
            </span>
          </label>

          <div style={styles.actionRow}>
            <button onClick={onCancel} style={styles.cancelBtn}>
              Back
            </button>
            <button
              onClick={() => onStart(selectedLang)}
              disabled={!agreed}
              style={{
                ...styles.startBtn,
                opacity: agreed ? 1 : 0.5,
                cursor: agreed ? 'pointer' : 'not-allowed',
              }}
            >
              <i className="fa-solid fa-play" style={{ marginRight: '6px' }}></i>
              I am ready to begin
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '1rem',
  },
  modal: {
    backgroundColor: 'var(--bg-surface, #ffffff)',
    color: 'var(--text-main, #1f1e1d)',
    borderRadius: '12px',
    width: '100%',
    maxWidth: '800px',
    maxHeight: '90vh',
    display: 'flex',
    flexDirection: 'column',
    boxShadow: 'var(--shadow-lg, 0 25px 50px -12px rgba(0, 0, 0, 0.25))',
    border: '1px solid var(--border-color, #e2e8f0)',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '1.25rem 1.5rem',
    borderBottom: '1px solid var(--border-color, #e8e6dc)',
  },
  title: {
    fontSize: '1.25rem',
    fontWeight: '700',
    color: 'var(--text-main, #1f1e1d)',
    margin: 0,
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.25rem',
    cursor: 'pointer',
    color: 'var(--text-muted, #a6a399)',
  },
  testMeta: {
    backgroundColor: 'var(--bg-subtle, #f8fafc)',
    padding: '1rem 1.5rem',
    borderBottom: '1px solid var(--border-color, #e2e8f0)',
  },
  metaLabel: {
    fontSize: '0.8rem',
    color: 'var(--text-muted, #64748b)',
    textTransform: 'uppercase',
    fontWeight: '600',
    marginRight: '8px',
  },
  metaVal: {
    fontSize: '1rem',
    color: 'var(--text-main, #1f1e1d)',
  },
  metaRow: {
    display: 'flex',
    gap: '1.5rem',
    marginTop: '0.5rem',
    fontSize: '0.875rem',
    color: 'var(--text-muted, #334155)',
  },
  content: {
    padding: '1.5rem',
    overflowY: 'auto',
    flex: 1,
    color: 'var(--text-main, #1f1e1d)',
  },
  sectionHeading: {
    fontSize: '0.95rem',
    fontWeight: '700',
    color: 'var(--text-main, #1e293b)',
    margin: '1rem 0 0.5rem 0',
  },
  list: {
    margin: '0.25rem 0',
    paddingLeft: '1.25rem',
    fontSize: '0.875rem',
    color: 'var(--text-muted, #475569)',
    lineHeight: 1.6,
  },
  legendGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
    gap: '0.75rem',
    margin: '0.75rem 0 1.25rem 0',
    backgroundColor: 'var(--bg-subtle, #f8fafc)',
    border: '1px solid var(--border-color, #e2e8f0)',
    padding: '0.75rem',
    borderRadius: '8px',
  },
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    fontSize: '0.8rem',
    color: 'var(--text-main, #334155)',
  },
  legendBadge: {
    width: '32px',
    height: '32px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '4px',
    fontWeight: '700',
    fontSize: '0.85rem',
    flexShrink: 0,
  },
  legendDot: {
    position: 'absolute',
    bottom: '-2px',
    right: '-2px',
    width: '10px',
    height: '10px',
    backgroundColor: '#16a34a',
    borderRadius: '50%',
    border: '2px solid #ffffff',
  },
  footer: {
    padding: '1.25rem 1.5rem',
    borderTop: '1px solid var(--border-color, #e8e6dc)',
    backgroundColor: 'var(--bg-subtle, #faf9f5)',
    borderRadius: '0 0 12px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    flexShrink: 0,
    zIndex: 10,
  },
  langSelectRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  langSelect: {
    padding: '0.35rem 0.65rem',
    borderRadius: '4px',
    border: '1px solid var(--border-color, #cbd5e1)',
    fontSize: '0.85rem',
    backgroundColor: 'var(--bg-surface, #ffffff)',
    color: 'var(--text-main, #1f1e1d)',
  },
  checkboxLabel: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.65rem',
    cursor: 'pointer',
    color: 'var(--text-main, #1f1e1d)',
  },
  actionRow: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.75rem',
    marginTop: '0.25rem',
  },
  cancelBtn: {
    backgroundColor: 'var(--bg-surface, #ffffff)',
    color: 'var(--text-muted, #475569)',
    border: '1px solid var(--border-color, #cbd5e1)',
    borderRadius: '6px',
    padding: '0.55rem 1.25rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  startBtn: {
    backgroundColor: '#b5573a',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.55rem 1.5rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
  },
  sectionalBox: {
    backgroundColor: 'var(--accent-subtle)',
    border: '1px solid var(--accent)',
    borderRadius: '8px',
    padding: '0.85rem 1rem',
    marginBottom: '1rem',
  },
  sectionalBoxTitle: {
    fontSize: '0.95rem',
    fontWeight: '700',
    color: 'var(--accent-text)',
    display: 'flex',
    alignItems: 'center',
  },
  secTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.8rem',
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '6px',
    overflow: 'hidden',
    border: '1px solid var(--border-color)',
  },
  secTh: {
    padding: '0.4rem 0.65rem',
    textAlign: 'left',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border-color)',
  },
  secThNum: {
    padding: '0.4rem 0.65rem',
    textAlign: 'right',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border-color)',
  },
  secTr: {
    borderBottom: '1px solid var(--border-subtle)',
  },
  secTd: {
    padding: '0.4rem 0.65rem',
    color: 'var(--text-main)',
  },
  secTdNum: {
    padding: '0.4rem 0.65rem',
    textAlign: 'right',
    color: 'var(--text-main)',
  },
};
