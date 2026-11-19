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

    for (const q of sec.questions) {
      const resp = responses[q.index];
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

    totalAll += sec.questions.length;
    answeredAll += answered;
    notAnsweredAll += notAnswered;
    markedAll += marked;
    notVisitedAll += notVisited;

    return {
      name: sec.name,
      total: sec.questions.length,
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
            <i className="fa-solid fa-clipboard-check" style={{ fontSize: '20px', color: '#1d4ed8' }}></i>
            <h3 style={styles.title}>Examination Summary</h3>
          </div>
          <button onClick={onCancel} style={styles.closeBtn} disabled={submitting}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div style={styles.content}>
          <p style={{ margin: '0 0 1rem 0', fontSize: '0.875rem', color: '#475569' }}>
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
                  <td style={{ ...styles.tdNum, color: '#16a34a', fontWeight: '600' }}>{s.answered}</td>
                  <td style={{ ...styles.tdNum, color: '#ea580c' }}>{s.notAnswered}</td>
                  <td style={{ ...styles.tdNum, color: '#7c3aed' }}>{s.marked}</td>
                  <td style={{ ...styles.tdNum, color: '#64748b' }}>{s.notVisited}</td>
                </tr>
              ))}
              <tr style={styles.totalRow}>
                <td style={styles.td}><strong>TOTAL</strong></td>
                <td style={styles.tdNum}><strong>{totalAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#16a34a' }}><strong>{answeredAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#ea580c' }}><strong>{notAnsweredAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#7c3aed' }}><strong>{markedAll}</strong></td>
                <td style={{ ...styles.tdNum, color: '#64748b' }}><strong>{notVisitedAll}</strong></td>
              </tr>
            </tbody>
          </table>

          <div style={styles.warningBox}>
            <i className="fa-solid fa-triangle-exclamation" style={{ color: '#d97706', fontSize: '18px' }}></i>
            <span style={{ fontSize: '0.85rem', color: '#92400e' }}>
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
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    width: '100%',
    maxWidth: '680px',
    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '1rem 1.25rem',
    borderBottom: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc',
  },
  title: {
    fontSize: '1.1rem',
    fontWeight: '700',
    color: '#0f172a',
    margin: 0,
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.15rem',
    cursor: 'pointer',
    color: '#94a3b8',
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
    backgroundColor: '#f1f5f9',
    borderBottom: '1px solid #cbd5e1',
  },
  th: {
    padding: '0.6rem 0.75rem',
    textAlign: 'left',
    color: '#334155',
    fontWeight: '600',
  },
  thNum: {
    padding: '0.6rem 0.75rem',
    textAlign: 'center',
    color: '#334155',
    fontWeight: '600',
  },
  tr: {
    borderBottom: '1px solid #e2e8f0',
  },
  td: {
    padding: '0.6rem 0.75rem',
    color: '#1e293b',
  },
  tdNum: {
    padding: '0.6rem 0.75rem',
    textAlign: 'center',
    color: '#334155',
  },
  totalRow: {
    backgroundColor: '#f8fafc',
    borderTop: '2px solid #cbd5e1',
  },
  warningBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    backgroundColor: '#fffbeb',
    border: '1px solid #fde68a',
    borderRadius: '6px',
    padding: '0.75rem 1rem',
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.75rem',
    padding: '1rem 1.25rem',
    backgroundColor: '#f8fafc',
    borderTop: '1px solid #e2e8f0',
  },
  cancelBtn: {
    backgroundColor: '#ffffff',
    color: '#334155',
    border: '1px solid #cbd5e1',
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
