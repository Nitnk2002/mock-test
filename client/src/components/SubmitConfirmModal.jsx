import React from 'react';

export default function SubmitConfirmModal({ sections, responses, onConfirm, onCancel, submitting }) {
  // Compute summary stats across all sections
  let totalAll = 0;
  let answeredAll = 0;
  let notAnsweredAll = 0;
  let markedAll = 0;
  let notVisitedAll = 0;

  const sectionSummaries = sections.map((sec) => {
    let answered = 0;
    let notAnswered = 0;
    let marked = 0;
    let notVisited = 0;

    const qIndices = (sec.questions && sec.questions.length > 0)
      ? sec.questions.map((q) => q.index)
      : (sec.questionIndexes || []);

    for (const qIdx of qIndices) {
      const resp = responses[qIdx];
      const status = resp ? resp.status : 'not_visited';

      if (status === 'answered' || status === 'answered_marked') {
        answered++;
      } else if (status === 'not_answered') {
        notAnswered++;
      } else if (status === 'marked') {
        marked++;
      } else {
        notVisited++;
      }
    }

    totalAll += qIndices.length;
    answeredAll += answered;
    notAnsweredAll += notAnswered;
    markedAll += marked;
    notVisitedAll += notVisited;

    return {
      name: sec.name,
      total: qIndices.length,
      answered,
      notAnswered,
      marked,
      notVisited,
    };
  });

  return (
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fa-solid fa-clipboard-check" style={{ fontSize: '20px', color: '#b5573a' }}></i>
            <h3 style={styles.title}>Examination Summary</h3>
          </div>
          <button onClick={onCancel} style={styles.closeBtn} disabled={submitting}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div style={styles.content}>
          <p style={{ margin: '0 0 1rem 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            Please review your question attempt summary before submitting your examination:
          </p>

          <table style={styles.table}>
            <thead>
              <tr style={styles.thRow}>
                <th style={styles.th}>Section Name</th>
                <th style={styles.thNum}>Total Qs</th>
                <th style={styles.thNum}>Answered</th>
                <th style={styles.thNum}>Not Answered</th>
                <th style={styles.thNum}>Marked</th>
                <th style={styles.thNum}>Not Visited</th>
              </tr>
            </thead>
            <tbody>
              {sectionSummaries.map((s, idx) => (
                <tr key={idx} style={styles.tr}>
                  <td style={styles.td}><strong>{s.name}</strong></td>
                  <td style={styles.tdNum}>{s.total}</td>
                  <td style={{ ...styles.tdNum, color: '#15803d', fontWeight: '600' }}>{s.answered}</td>
                  <td style={{ ...styles.tdNum, color: '#c2410c' }}>{s.notAnswered}</td>
                  <td style={{ ...styles.tdNum, color: '#6d28d9' }}>{s.marked}</td>
                  <td style={{ ...styles.tdNum, color: 'var(--text-muted)' }}>{s.notVisited}</td>
                </tr>
              ))}
              <tr style={styles.totalRow}>
                <td style={styles.td}><strong>TOTAL</strong></td>
                <td style={styles.tdNum}><strong>{totalAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#15803d' }}><strong>{answeredAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#c2410c' }}><strong>{notAnsweredAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#6d28d9' }}><strong>{markedAll}</strong></td>
                <td style={{ ...styles.tdNum, color: 'var(--text-muted)' }}><strong>{notVisitedAll}</strong></td>
              </tr>
            </tbody>
          </table>

          <div style={styles.warningBox}>
            <i className="fa-solid fa-triangle-exclamation" style={{ color: 'var(--warning-text)', fontSize: '18px' }}></i>
            <span style={{ fontSize: '0.85rem', color: 'var(--warning-text)' }}>
              Are you sure you want to submit? Once submitted, you cannot change your answers.
            </span>
          </div>
        </div>

        <div style={styles.footer}>
          <button
            type="button"
            onClick={onCancel}
            style={styles.cancelBtn}
            disabled={submitting}
          >
            Resume Test
          </button>
          <button
            type="button"
            onClick={onConfirm}
            style={{
              ...styles.submitBtn,
              opacity: submitting ? 0.7 : 1,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '6px' }}></i>
                Submitting...
              </>
            ) : (
              <>
                <i className="fa-solid fa-check-double" style={{ marginRight: '6px' }}></i>
                Submit Examination
              </>
            )}
          </button>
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
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1100,
    padding: '1rem',
  },
  modal: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    width: '100%',
    maxWidth: '680px',
    boxShadow: 'var(--shadow-lg)',
    border: '1px solid var(--border-color)',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '1rem 1.25rem',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
  },
  title: {
    fontSize: '1.1rem',
    fontWeight: '700',
    color: 'var(--text-main)',
    margin: 0,
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.15rem',
    cursor: 'pointer',
    color: 'var(--text-muted)',
  },
  content: {
    padding: '1.25rem',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.85rem',
    marginBottom: '1rem',
  },
  thRow: {
    backgroundColor: 'var(--bg-subtle)',
    borderBottom: '1px solid var(--border-color)',
  },
  th: {
    padding: '0.6rem 0.75rem',
    textAlign: 'left',
    color: 'var(--text-muted)',
    fontWeight: '600',
  },
  thNum: {
    padding: '0.6rem 0.75rem',
    textAlign: 'center',
    color: 'var(--text-muted)',
    fontWeight: '600',
  },
  tr: {
    borderBottom: '1px solid var(--border-color)',
  },
  td: {
    padding: '0.6rem 0.75rem',
    color: 'var(--text-main)',
  },
  tdNum: {
    padding: '0.6rem 0.75rem',
    textAlign: 'center',
    color: 'var(--text-muted)',
  },
  totalRow: {
    backgroundColor: 'var(--bg-subtle)',
    borderTop: '2px solid var(--border-color)',
  },
  warningBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    backgroundColor: 'var(--warning-subtle)',
    border: '1px solid var(--warning)',
    borderRadius: '6px',
    padding: '0.75rem 1rem',
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.75rem',
    padding: '1rem 1.25rem',
    backgroundColor: 'var(--bg-subtle)',
    borderTop: '1px solid var(--border-color)',
  },
  cancelBtn: {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.55rem 1.25rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  submitBtn: {
    backgroundColor: '#16a34a',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.55rem 1.5rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
  },
};
