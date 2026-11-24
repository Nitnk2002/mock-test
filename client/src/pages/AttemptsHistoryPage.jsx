import React, { useState, useEffect } from 'react';

export default function AttemptsHistoryPage({ onSelectAttempt, onBackToLibrary }) {
  const [attempts, setAttempts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchHistory = async (page = 1) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/attempts?page=${page}&limit=15`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to load attempt history');
      }
      const data = await res.json();
      setAttempts(data.attempts || []);
      setPagination(data.pagination || { page: 1, limit: 15, total: 0, totalPages: 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory(pagination.page);
  }, [pagination.page]);

  const formatSeconds = (sec) => {
    if (!sec) return '0s';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <button onClick={onBackToLibrary} style={styles.backBtn}>
            <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i>
            Back to Library
          </button>
          <h2 style={styles.title}>My Test History</h2>
          <p style={styles.subtitle}>Review your past mock-test performances, detailed solutions, and progress.</p>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div style={styles.loadingBox}>
          <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '28px', color: '#c96442' }}></i>
          <p style={{ marginTop: '0.75rem', color: '#5c5a52' }}>Loading your test history...</p>
        </div>
      ) : error ? (
        <div style={styles.errorBox}>
          <i className="fa-solid fa-triangle-exclamation" style={{ color: '#dc2626', fontSize: '24px' }}></i>
          <p style={{ margin: '0.5rem 0', color: '#991b1b' }}>{error}</p>
          <button onClick={() => fetchHistory(1)} style={styles.retryBtn}>Retry</button>
        </div>
      ) : attempts.length === 0 ? (
        <div style={styles.emptyBox}>
          <i className="fa-solid fa-clipboard-question" style={{ fontSize: '40px', color: '#a6a399' }}></i>
          <h3 style={{ margin: '1rem 0 0.5rem 0', color: '#1f1e1d' }}>No Tests Attempted Yet</h3>
          <p style={{ color: '#6f6c63', margin: '0 0 1.25rem 0' }}>Take your first mock examination from the library to see your analytics here.</p>
          <button onClick={onBackToLibrary} style={styles.startBtn}>
            Browse Mock Tests
          </button>
        </div>
      ) : (
        <div style={styles.tableCard}>
          <div style={styles.tableResponsive}>
            <table style={styles.table}>
              <thead>
                <tr style={styles.tableHead}>
                  <th style={styles.th}>Test Name</th>
                  <th style={styles.th}>Date & Time</th>
                  <th style={styles.thCenter}>Score</th>
                  <th style={styles.thCenter}>Accuracy</th>
                  <th style={styles.thCenter}>Time Used</th>
                  <th style={styles.thCenter}>Status</th>
                  <th style={styles.thRight}>Action</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((att) => {
                  const isSubmitted = att.status === 'submitted' || att.status === 'auto_submitted';
                  const dateStr = new Date(att.submittedAt || att.startedAt).toLocaleDateString();
                  const timeStr = new Date(att.submittedAt || att.startedAt).toLocaleTimeString();

                  return (
                    <tr key={att.id} style={styles.tr}>
                      <td style={styles.tdTitle}>
                        <div style={{ fontWeight: '600', color: '#1f1e1d' }}>{att.testTitle}</div>
                        <div style={styles.metaSub}>
                          <span>{att.category}</span>
                          {att.testType && <span> • {att.testType.replace('_', ' ')}</span>}
                        </div>
                      </td>
                      <td style={styles.tdDate}>
                        <div>{dateStr}</div>
                        <div style={{ fontSize: '0.75rem', color: '#a6a399' }}>{timeStr}</div>
                      </td>
                      <td style={styles.tdCenter}>
                        {isSubmitted ? (
                          <div>
                            <strong style={{ color: '#b5573a', fontSize: '1rem' }}>{att.totalScore}</strong>
                            <span style={{ color: '#a6a399', fontSize: '0.8rem' }}> / {att.maxPossibleScore}</span>
                          </div>
                        ) : (
                          <span style={{ color: '#a6a399' }}>In Progress</span>
                        )}
                      </td>
                      <td style={styles.tdCenter}>
                        {isSubmitted ? (
                          <strong style={{ color: '#15803d' }}>{att.accuracyPct}%</strong>
                        ) : (
                          <span style={{ color: '#a6a399' }}>-</span>
                        )}
                      </td>
                      <td style={styles.tdCenter}>
                        {formatSeconds(att.timeTakenSeconds)}
                      </td>
                      <td style={styles.tdCenter}>
                        <span style={isSubmitted ? styles.statusBadgeSubmitted : styles.statusBadgeInProgress}>
                          {att.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td style={styles.tdRight}>
                        {isSubmitted ? (
                          <button
                            onClick={() => onSelectAttempt(att.id)}
                            style={styles.viewResultBtn}
                          >
                            <i className="fa-solid fa-chart-simple" style={{ marginRight: '4px' }}></i>
                            Result
                          </button>
                        ) : (
                          <button
                            onClick={() => onSelectAttempt(att.id)}
                            style={styles.resumeBtn}
                          >
                            Resume
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div style={styles.paginationBar}>
              <button
                onClick={() => setPagination((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
                disabled={pagination.page === 1}
                style={pagination.page === 1 ? styles.pageBtnDisabled : styles.pageBtn}
              >
                Previous
              </button>
              <span style={styles.pageText}>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                onClick={() => setPagination((p) => ({ ...p, page: Math.min(p.totalPages, p.page + 1) }))}
                disabled={pagination.page === pagination.totalPages}
                style={pagination.page === pagination.totalPages ? styles.pageBtnDisabled : styles.pageBtn}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  backBtn: {
    backgroundColor: 'transparent',
    border: 'none',
    color: '#c96442',
    fontSize: '0.85rem',
    fontWeight: '600',
    cursor: 'pointer',
    padding: '0 0 0.5rem 0',
    display: 'inline-flex',
    alignItems: 'center',
  },
  title: {
    margin: '0 0 0.25rem 0',
    fontSize: '1.5rem',
    fontWeight: '700',
    color: '#1f1e1d',
  },
  subtitle: {
    margin: 0,
    fontSize: '0.9rem',
    color: '#6f6c63',
  },
  loadingBox: {
    textAlign: 'center',
    padding: '3rem',
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    border: '1px solid #e8e6dc',
  },
  errorBox: {
    padding: '1.5rem',
    backgroundColor: '#fef2f2',
    borderRadius: '8px',
    border: '1px solid #fecaca',
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: '#dc2626',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.4rem 1rem',
    cursor: 'pointer',
  },
  emptyBox: {
    textAlign: 'center',
    padding: '3.5rem 1rem',
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e8e6dc',
  },
  startBtn: {
    backgroundColor: '#c96442',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.6rem 1.25rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  tableCard: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e8e6dc',
    boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05)',
    overflow: 'hidden',
  },
  tableResponsive: {
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.9rem',
  },
  tableHead: {
    backgroundColor: '#faf9f5',
    borderBottom: '1px solid #e8e6dc',
  },
  th: {
    textAlign: 'left',
    padding: '0.85rem 1.25rem',
    fontWeight: '600',
    color: '#5c5a52',
    fontSize: '0.825rem',
    textTransform: 'uppercase',
  },
  thCenter: {
    textAlign: 'center',
    padding: '0.85rem 1rem',
    fontWeight: '600',
    color: '#5c5a52',
    fontSize: '0.825rem',
    textTransform: 'uppercase',
  },
  thRight: {
    textAlign: 'right',
    padding: '0.85rem 1.25rem',
    fontWeight: '600',
    color: '#5c5a52',
    fontSize: '0.825rem',
    textTransform: 'uppercase',
  },
  tr: {
    borderBottom: '1px solid #f0eee6',
  },
  tdTitle: {
    padding: '1rem 1.25rem',
    minWidth: '220px',
  },
  metaSub: {
    fontSize: '0.75rem',
    color: '#6f6c63',
    marginTop: '0.2rem',
  },
  tdDate: {
    padding: '1rem',
    fontSize: '0.85rem',
    color: '#3d3b36',
    whiteSpace: 'nowrap',
  },
  tdCenter: {
    textAlign: 'center',
    padding: '1rem',
  },
  tdRight: {
    textAlign: 'right',
    padding: '1rem 1.25rem',
    whiteSpace: 'nowrap',
  },
  statusBadgeSubmitted: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  statusBadgeInProgress: {
    backgroundColor: '#fef3c7',
    color: '#b45309',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  viewResultBtn: {
    backgroundColor: '#c96442',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.4rem 0.85rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  resumeBtn: {
    backgroundColor: '#d97706',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.4rem 0.85rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  paginationBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.85rem 1.25rem',
    borderTop: '1px solid #e8e6dc',
  },
  pageBtn: {
    backgroundColor: '#ffffff',
    border: '1px solid #d6d3c6',
    borderRadius: '6px',
    padding: '0.35rem 0.8rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#3d3b36',
    cursor: 'pointer',
  },
  pageBtnDisabled: {
    backgroundColor: '#f0eee6',
    border: '1px solid #e8e6dc',
    borderRadius: '6px',
    padding: '0.35rem 0.8rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#a6a399',
    cursor: 'not-allowed',
  },
  pageText: {
    fontSize: '0.85rem',
    color: '#5c5a52',
  },
};
