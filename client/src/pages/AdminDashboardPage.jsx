import React, { useState, useEffect } from 'react';

export default function AdminDashboardPage({ onBack }) {
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/dashboard');
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to load admin dashboard');
      }
      const data = await res.json();
      setDashboardData(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleExportCsv = (endpoint, filename) => {
    // Direct browser download via hidden anchor
    const link = document.createElement('a');
    link.href = endpoint;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) {
    return (
      <div style={styles.centerContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '32px', color: '#c96442' }}></i>
        <p style={{ marginTop: '1rem', color: '#5c5a52' }}>Loading admin intelligence dashboard...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={styles.centerContainer}>
        <div style={styles.errorCard}>
          <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '28px', color: '#ef4444', marginBottom: '8px' }}></i>
          <h3>Failed to load dashboard</h3>
          <p>{error}</p>
          <button onClick={loadData} style={styles.btnPrimary}>
            <i className="fa-solid fa-rotate-right" style={{ marginRight: '6px' }}></i> Try Again
          </button>
        </div>
      </div>
    );
  }

  const { users, coverage, questionDifficulty } = dashboardData || {};
  const { mostMissed, mostSkipped } = questionDifficulty || {};

  return (
    <div style={styles.container}>
      {/* Top Header */}
      <div style={styles.headerRow}>
        <div>
          <h1 style={styles.pageTitle}>
            <i className="fa-solid fa-gauge-high" style={{ color: '#c96442', marginRight: '10px' }}></i>
            Study Group Administration & Intelligence
          </h1>
          <p style={styles.pageSubtitle}>
            Overview of cohort activity, mock coverage, question difficulty hotspots, and raw data exports.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={onBack} style={styles.btnSecondary}>
            <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i> Back
          </button>
        </div>
      </div>

      {/* KPI Cards: Coverage & Total Candidates */}
      <div style={styles.kpiGrid}>
        <div style={styles.kpiCard}>
          <div style={styles.kpiIconBox('#fbeee8', '#c96442')}>
            <i className="fa-solid fa-layer-group" style={{ fontSize: '22px' }}></i>
          </div>
          <div>
            <div style={styles.kpiValue}>{coverage?.coveragePct || 0}%</div>
            <div style={styles.kpiLabel}>Cohort Mock Coverage</div>
            <div style={styles.kpiSub}>
              {coverage?.distinctAttemptedMocks || 0} of {coverage?.totalCatalogMocks || 0} catalog mocks attempted
            </div>
          </div>
        </div>

        <div style={styles.kpiCard}>
          <div style={styles.kpiIconBox('#ecfdf5', '#059669')}>
            <i className="fa-solid fa-users" style={{ fontSize: '22px' }}></i>
          </div>
          <div>
            <div style={styles.kpiValue}>{users?.length || 0}</div>
            <div style={styles.kpiLabel}>Study Group Members</div>
            <div style={styles.kpiSub}>Enrolled accounts</div>
          </div>
        </div>

        <div style={styles.kpiCard}>
          <div style={styles.kpiIconBox('#fef3c7', '#d97706')}>
            <i className="fa-solid fa-file-arrow-down" style={{ fontSize: '22px' }}></i>
          </div>
          <div>
            <div style={styles.kpiValue}>Raw Data</div>
            <div style={styles.kpiLabel}>1-Click CSV Exports</div>
            <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
              <button
                onClick={() => handleExportCsv('/api/admin/export/attempts.csv', 'attempts.csv')}
                style={styles.exportPillBtn}
                title="Download attempts history as CSV"
              >
                <i className="fa-solid fa-download" style={{ marginRight: '4px' }}></i> Attempts
              </button>
              <button
                onClick={() => handleExportCsv('/api/admin/export/responses.csv', 'responses.csv')}
                style={styles.exportPillBtn}
                title="Download item-level responses as CSV"
              >
                <i className="fa-solid fa-download" style={{ marginRight: '4px' }}></i> Responses
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Candidate Activity Table */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>
          <i className="fa-solid fa-user-check" style={{ color: '#c96442', marginRight: '8px' }}></i>
          Candidate Activity & Performance Overview
        </h3>
        <p style={styles.cardSub}>Aggregated test volume and average metrics per student</p>

        {users && users.length > 0 ? (
          <div style={styles.tableWrapper}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Candidate</th>
                  <th style={styles.th}>Username</th>
                  <th style={styles.thCenter}>Role</th>
                  <th style={styles.thCenter}>Last Active</th>
                  <th style={styles.thCenter}>Total Attempts</th>
                  <th style={styles.thCenter}>Completed</th>
                  <th style={styles.thCenter}>Completion Rate</th>
                  <th style={styles.thCenter}>Avg Score</th>
                  <th style={styles.thCenter}>Avg Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} style={styles.tr}>
                    <td style={styles.tdBold}>{u.displayName}</td>
                    <td style={styles.td}>{u.username}</td>
                    <td style={styles.tdCenter}>
                      <span style={u.role === 'admin' ? styles.adminBadge : styles.memberBadge}>
                        {u.role}
                      </span>
                    </td>
                    <td style={styles.tdCenter}>
                      {u.lastActiveAt ? new Date(u.lastActiveAt).toLocaleDateString('en-IN') : 'Never'}
                    </td>
                    <td style={styles.tdCenter}>{u.totalAttempts}</td>
                    <td style={styles.tdCenter}>{u.completedAttempts}</td>
                    <td style={styles.tdCenter}>
                      <span style={{ fontWeight: '500' }}>{u.completionRate}%</span>
                    </td>
                    <td style={styles.tdCenter}>
                      <span style={{ fontWeight: '600', color: '#9a4a31' }}>{u.avgScore}</span>
                    </td>
                    <td style={styles.tdCenter}>
                      <span style={u.avgAccuracy >= 70 ? styles.badgeSuccess : styles.badgeNeutral}>
                        {u.avgAccuracy}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={styles.emptyState}>No candidate records found.</div>
        )}
      </div>

      {/* Question Difficulty Hotspots */}
      <div style={styles.difficultyGrid}>
        {/* Most Missed Questions */}
        <div style={styles.card}>
          <h3 style={styles.cardTitle}>
            <i className="fa-solid fa-triangle-exclamation" style={{ color: '#ef4444', marginRight: '8px' }}></i>
            Top Missed Questions (Lowest Accuracy)
          </h3>
          <p style={styles.cardSub}>Questions with &ge; 3 cohort attempts where candidates struggled most</p>

          {mostMissed && mostMissed.length > 0 ? (
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Mock ID</th>
                    <th style={styles.thCenter}>Q#</th>
                    <th style={styles.th}>Topic / Subject</th>
                    <th style={styles.thCenter}>Attempts</th>
                    <th style={styles.thCenter}>Accuracy</th>
                  </tr>
                </thead>
                <tbody>
                  {mostMissed.map((q, idx) => (
                    <tr key={`${q.testId}_${q.questionIndex}_${idx}`} style={styles.tr}>
                      <td style={styles.tdBold}>{q.testId}</td>
                      <td style={styles.tdCenter}>Q{q.questionIndex + 1}</td>
                      <td style={styles.td}>
                        <div>{q.topic}</div>
                        <div style={{ fontSize: '11px', color: '#a6a399' }}>{q.subject} ({q.sectionName})</div>
                      </td>
                      <td style={styles.tdCenter}>{q.attempts} ({q.incorrect} wrong)</td>
                      <td style={styles.tdCenter}>
                        <span style={styles.badgeDanger}>{q.accuracyPct}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={styles.emptyState}>Not enough group attempt data yet (&ge; 3 attempts required).</div>
          )}
        </div>

        {/* Most Skipped Questions */}
        <div style={styles.card}>
          <h3 style={styles.cardTitle}>
            <i className="fa-solid fa-forward" style={{ color: '#f59e0b', marginRight: '8px' }}></i>
            Top Skipped Questions (Highest Skip Rate)
          </h3>
          <p style={styles.cardSub}>Questions with &ge; 3 impressions that students chose to skip</p>

          {mostSkipped && mostSkipped.length > 0 ? (
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Mock ID</th>
                    <th style={styles.thCenter}>Q#</th>
                    <th style={styles.th}>Topic / Subject</th>
                    <th style={styles.thCenter}>Impressions</th>
                    <th style={styles.thCenter}>Skip Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {mostSkipped.map((q, idx) => (
                    <tr key={`${q.testId}_${q.questionIndex}_${idx}`} style={styles.tr}>
                      <td style={styles.tdBold}>{q.testId}</td>
                      <td style={styles.tdCenter}>Q{q.questionIndex + 1}</td>
                      <td style={styles.td}>
                        <div>{q.topic}</div>
                        <div style={{ fontSize: '11px', color: '#a6a399' }}>{q.subject} ({q.sectionName})</div>
                      </td>
                      <td style={styles.tdCenter}>{q.impressions} ({q.skipped} skipped)</td>
                      <td style={styles.tdCenter}>
                        <span style={styles.badgeWarning}>{q.skipRatePct}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={styles.emptyState}>Not enough impression data yet (&ge; 3 impressions required).</div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1120px',
    margin: '0 auto',
    padding: '1.5rem',
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1.5rem',
    flexWrap: 'wrap',
    gap: '12px',
  },
  pageTitle: {
    fontSize: '22px',
    fontWeight: '700',
    color: '#2b2a27',
    margin: 0,
  },
  pageSubtitle: {
    fontSize: '14px',
    color: '#6f6c63',
    margin: '4px 0 0',
  },
  kpiGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
    gap: '1rem',
    marginBottom: '1.5rem',
  },
  kpiCard: {
    backgroundColor: '#ffffff',
    padding: '1.25rem',
    borderRadius: '8px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
    border: '1px solid #e8e6dc',
  },
  kpiIconBox: (bg, color) => ({
    width: '48px',
    height: '48px',
    borderRadius: '10px',
    backgroundColor: bg,
    color: color,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  }),
  kpiValue: {
    fontSize: '22px',
    fontWeight: '700',
    color: '#1f1e1d',
  },
  kpiLabel: {
    fontSize: '13px',
    fontWeight: '600',
    color: '#5c5a52',
  },
  kpiSub: {
    fontSize: '11px',
    color: '#a6a399',
    marginTop: '2px',
  },
  exportPillBtn: {
    padding: '4px 8px',
    backgroundColor: '#fbeee8',
    color: '#c96442',
    border: '1px solid #bfdbfe',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: '600',
    cursor: 'pointer',
  },
  card: {
    backgroundColor: '#ffffff',
    padding: '1.25rem',
    borderRadius: '8px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
    border: '1px solid #e8e6dc',
    marginBottom: '1.5rem',
  },
  cardTitle: {
    fontSize: '16px',
    fontWeight: '600',
    color: '#2b2a27',
    margin: 0,
  },
  cardSub: {
    fontSize: '12px',
    color: '#6f6c63',
    margin: '3px 0 0',
  },
  tableWrapper: {
    overflowX: 'auto',
    marginTop: '1rem',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  },
  th: {
    textAlign: 'left',
    padding: '10px 12px',
    backgroundColor: '#faf9f5',
    color: '#5c5a52',
    fontWeight: '600',
    borderBottom: '1px solid #e8e6dc',
  },
  thCenter: {
    textAlign: 'center',
    padding: '10px 12px',
    backgroundColor: '#faf9f5',
    color: '#5c5a52',
    fontWeight: '600',
    borderBottom: '1px solid #e8e6dc',
  },
  tr: {
    borderBottom: '1px solid #f0eee6',
  },
  td: {
    padding: '10px 12px',
    color: '#5c5a52',
  },
  tdBold: {
    padding: '10px 12px',
    fontWeight: '600',
    color: '#2b2a27',
  },
  tdCenter: {
    padding: '10px 12px',
    textAlign: 'center',
    color: '#5c5a52',
  },
  badgeSuccess: {
    padding: '3px 8px',
    borderRadius: '4px',
    backgroundColor: '#ecfdf5',
    color: '#065f46',
    fontWeight: '600',
    fontSize: '12px',
  },
  badgeWarning: {
    padding: '3px 8px',
    borderRadius: '4px',
    backgroundColor: '#fef3c7',
    color: '#92400e',
    fontWeight: '600',
    fontSize: '12px',
  },
  badgeDanger: {
    padding: '3px 8px',
    borderRadius: '4px',
    backgroundColor: '#fef2f2',
    color: '#991b1b',
    fontWeight: '600',
    fontSize: '12px',
  },
  badgeNeutral: {
    padding: '3px 8px',
    borderRadius: '4px',
    backgroundColor: '#f0eee6',
    color: '#5c5a52',
    fontSize: '12px',
  },
  adminBadge: {
    padding: '2px 8px',
    borderRadius: '12px',
    backgroundColor: '#fef3c7',
    color: '#b45309',
    fontSize: '11px',
    fontWeight: '600',
  },
  memberBadge: {
    padding: '2px 8px',
    borderRadius: '12px',
    backgroundColor: '#f0eee6',
    color: '#5c5a52',
    fontSize: '11px',
  },
  difficultyGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
    gap: '1.25rem',
  },
  btnPrimary: {
    padding: '8px 14px',
    backgroundColor: '#c96442',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    fontSize: '13px',
    fontWeight: '500',
    cursor: 'pointer',
  },
  btnSecondary: {
    padding: '8px 14px',
    backgroundColor: '#f0eee6',
    color: '#3d3b36',
    border: '1px solid #d6d3c6',
    borderRadius: '6px',
    fontSize: '13px',
    fontWeight: '500',
    cursor: 'pointer',
  },
  centerContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '400px',
  },
  errorCard: {
    backgroundColor: '#ffffff',
    padding: '2rem',
    borderRadius: '8px',
    border: '1px solid #fecaca',
    textAlign: 'center',
    maxWidth: '400px',
  },
  emptyState: {
    padding: '2rem',
    textAlign: 'center',
    color: '#a6a399',
    fontSize: '13px',
  },
};
