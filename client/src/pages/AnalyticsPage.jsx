import React, { useState, useEffect } from 'react';

export default function AnalyticsPage({ onBackToLibrary }) {
  const [activeTab, setActiveTab] = useState('personal'); // 'personal' | 'leaderboard'
  const [personalData, setPersonalData] = useState(null);
  const [leaderboardData, setLeaderboardData] = useState(null);
  const [meVsGroupData, setMeVsGroupData] = useState(null);
  const [minTests, setMinTests] = useState(3);
  const [selectedMockId, setSelectedMockId] = useState('');
  const [mockLeaderboard, setMockLeaderboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Fetch Personal Analytics & Benchmarks
  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [resPersonal, resLeaderboard, resMeVsGroup] = await Promise.all([
        fetch('/api/analytics/me'),
        fetch(`/api/analytics/leaderboard?min_tests=${minTests}`),
        fetch('/api/analytics/me-vs-group'),
      ]);

      if (!resPersonal.ok || !resLeaderboard.ok || !resMeVsGroup.ok) {
        throw new Error('Failed to load analytics data');
      }

      const [pData, lData, mData] = await Promise.all([
        resPersonal.json(),
        resLeaderboard.json(),
        resMeVsGroup.json(),
      ]);

      setPersonalData(pData);
      setLeaderboardData(lData.leaderboard || []);
      setMeVsGroupData(mData);
    } catch (err) {
      setError(err.message || 'Error fetching analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [minTests]);

  // Fetch Per-Mock Leaderboard when selected
  const handleFetchMockLeaderboard = async (testId) => {
    if (!testId) {
      setMockLeaderboard(null);
      return;
    }
    try {
      const res = await fetch(`/api/analytics/leaderboard/${encodeURIComponent(testId)}`);
      if (res.ok) {
        const data = await res.json();
        setMockLeaderboard(data.leaderboard || []);
      }
    } catch (e) {
      console.warn('Failed to load per-mock leaderboard:', e);
    }
  };

  if (loading) {
    return (
      <div style={styles.centerContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '32px', color: '#c96442' }}></i>
        <p style={{ marginTop: '1rem', color: '#5c5a52' }}>Crunching performance analytics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={styles.centerContainer}>
        <div style={styles.errorCard}>
          <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '28px', color: '#ef4444', marginBottom: '8px' }}></i>
          <h3>Failed to load analytics</h3>
          <p>{error}</p>
          <button onClick={loadData} style={styles.btnPrimary}>
            <i className="fa-solid fa-rotate-right" style={{ marginRight: '6px' }}></i> Try Again
          </button>
        </div>
      </div>
    );
  }

  const { summary, weeklyActivity, scoreTrend, hasEnoughTrendData, subjects, topicsSummary, improvements } = personalData || {};

  return (
    <div style={styles.container}>
      {/* Page Header */}
      <div style={styles.headerRow}>
        <div>
          <h1 style={styles.pageTitle}>
            <i className="fa-solid fa-chart-line" style={{ color: '#c96442', marginRight: '10px' }}></i>
            Performance Analytics & Group Leaderboard
          </h1>
          <p style={styles.pageSubtitle}>
            Track your study streaks, subject strengths, retake gains, and group standings.
          </p>
        </div>
        <button onClick={onBackToLibrary} style={styles.btnSecondary}>
          <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i> Back to Library
        </button>
      </div>

      {/* Navigation Tabs */}
      <div style={styles.tabBar}>
        <button
          onClick={() => setActiveTab('personal')}
          style={activeTab === 'personal' ? styles.tabActive : styles.tabInactive}
        >
          <i className="fa-solid fa-user-graduate" style={{ marginRight: '8px' }}></i>
          Personal Progress
        </button>
        <button
          onClick={() => setActiveTab('leaderboard')}
          style={activeTab === 'leaderboard' ? styles.tabActive : styles.tabInactive}
        >
          <i className="fa-solid fa-trophy" style={{ marginRight: '8px', color: '#eab308' }}></i>
          Group Leaderboard & Benchmarks
        </button>
      </div>

      {/* TAB 1: PERSONAL PROGRESS */}
      {activeTab === 'personal' && (
        <div style={styles.tabContent}>
          {/* Top KPI Cards */}
          <div style={styles.kpiGrid}>
            <div style={styles.kpiCard}>
              <div style={styles.kpiIconBox('#fef3c7', '#d97706')}>
                <i className="fa-solid fa-fire" style={{ fontSize: '22px' }}></i>
              </div>
              <div>
                <div style={styles.kpiValue}>
                  {summary?.currentStreak || 0} <span style={{ fontSize: '15px', fontWeight: 'normal', color: '#6f6c63' }}>days</span>
                </div>
                <div style={styles.kpiLabel}>Current Streak (IST)</div>
                <div style={styles.kpiSub}>Best: {summary?.bestStreak || 0} days | Active: {summary?.activeDaysCount || 0} days</div>
              </div>
            </div>

            <div style={styles.kpiCard}>
              <div style={styles.kpiIconBox('#fbeee8', '#c96442')}>
                <i className="fa-solid fa-list-check" style={{ fontSize: '22px' }}></i>
              </div>
              <div>
                <div style={styles.kpiValue}>{summary?.testsCompleted || 0}</div>
                <div style={styles.kpiLabel}>Completed Tests</div>
                <div style={styles.kpiSub}>Full attempts submitted</div>
              </div>
            </div>

            <div style={styles.kpiCard}>
              <div style={styles.kpiIconBox('#ecfdf5', '#059669')}>
                <i className="fa-solid fa-hourglass-half" style={{ fontSize: '22px' }}></i>
              </div>
              <div>
                <div style={styles.kpiValue}>
                  {Math.floor((summary?.totalTimePracticedSeconds || 0) / 3600)}h {Math.round(((summary?.totalTimePracticedSeconds || 0) % 3600) / 60)}m
                </div>
                <div style={styles.kpiLabel}>Practice Time</div>
                <div style={styles.kpiSub}>Total exam time logged</div>
              </div>
            </div>

            <div style={styles.kpiCard}>
              <div style={styles.kpiIconBox('#f5f3ff', '#7c3aed')}>
                <i className="fa-solid fa-award" style={{ fontSize: '22px' }}></i>
              </div>
              <div>
                <div style={styles.kpiValue}>
                  {typeof meVsGroupData?.percentileRank === 'number' ? `${meVsGroupData.percentileRank}%` : 'Not enough data'}
                </div>
                <div style={styles.kpiLabel}>Group Percentile</div>
                <div style={styles.kpiSub}>
                  {meVsGroupData?.totalCandidates >= 3
                    ? `Across ${meVsGroupData.totalCandidates} peer candidates`
                    : 'Requires \u2265 3 active peer candidates'}
                </div>
              </div>
            </div>
          </div>

          {/* Section: 7-Day Activity & Trend Charts */}
          <div style={styles.chartsGrid}>
            {/* Weekly Activity SVG Bar Chart */}
            <div style={styles.card}>
              <h3 style={styles.cardTitle}>
                <i className="fa-solid fa-calendar-week" style={{ color: '#c96442', marginRight: '8px' }}></i>
                Weekly Activity (Last 7 Days)
              </h3>
              <p style={styles.cardSub}>Tests taken and practice minutes per day (Asia/Kolkata)</p>

              {weeklyActivity && weeklyActivity.length > 0 ? (
                <div style={{ marginTop: '1rem' }}>
                  <svg viewBox="0 0 420 180" style={{ width: '100%', height: 'auto', maxHeight: '200px' }}>
                    {/* Baseline */}
                    <line x1="20" y1="140" x2="400" y2="140" stroke="#e8e6dc" strokeWidth="1" />
                    {weeklyActivity.map((day, idx) => {
                      const x = 35 + idx * 54;
                      // Height proportional to time or tests (scale max 60 min to 100px)
                      const barHeight = Math.min(100, Math.max(day.testsCount > 0 ? 12 : 2, day.timeMinutes * 1.5));
                      const y = 140 - barHeight;
                      const hasActivity = day.testsCount > 0;
                      return (
                        <g key={day.date}>
                          {/* Bar */}
                          <rect
                            x={x}
                            y={y}
                            width="28"
                            height={barHeight}
                            rx="4"
                            fill={hasActivity ? '#d97757' : '#f0eee6'}
                          />
                          {/* Value above bar */}
                          {hasActivity && (
                            <text
                              x={x + 14}
                              y={y - 6}
                              textAnchor="middle"
                              fontSize="10"
                              fill="#9a4a31"
                              fontWeight="bold"
                            >
                              {day.testsCount}t
                            </text>
                          )}
                          {/* Day Label */}
                          <text
                            x={x + 14}
                            y="158"
                            textAnchor="middle"
                            fontSize="11"
                            fill="#6f6c63"
                            fontWeight="500"
                          >
                            {day.day}
                          </text>
                          {/* Date label */}
                          <text
                            x={x + 14}
                            y="172"
                            textAnchor="middle"
                            fontSize="9"
                            fill="#a6a399"
                          >
                            {day.date.slice(5)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <div style={styles.chartLegend}>
                    <span style={{ fontSize: '12px', color: '#6f6c63' }}>
                      <span style={{ display: 'inline-block', width: '10px', height: '10px', backgroundColor: '#d97757', borderRadius: '2px', marginRight: '4px' }}></span>
                      Active Study Day ({'t'} = tests taken)
                    </span>
                  </div>
                </div>
              ) : (
                <div style={styles.emptyState}>No activity recorded in the past 7 days</div>
              )}
            </div>

            {/* Score & Accuracy Trend SVG Line Chart */}
            <div style={styles.card}>
              <h3 style={styles.cardTitle}>
                <i className="fa-solid fa-chart-area" style={{ color: '#059669', marginRight: '8px' }}></i>
                Score & Accuracy Trend
              </h3>
              <p style={styles.cardSub}>Percentage scores across chronological attempts</p>

              {scoreTrend && scoreTrend.length > 0 ? (
                <div style={{ marginTop: '1rem' }}>
                  <svg viewBox="0 0 440 180" style={{ width: '100%', height: 'auto', maxHeight: '200px' }}>
                    {/* Horizontal Gridlines */}
                    <line x1="30" y1="20" x2="420" y2="20" stroke="#f0eee6" strokeWidth="1" />
                    <text x="25" y="24" textAnchor="end" fontSize="10" fill="#a6a399">100%</text>
                    <line x1="30" y1="60" x2="420" y2="60" stroke="#f0eee6" strokeWidth="1" />
                    <text x="25" y="64" textAnchor="end" fontSize="10" fill="#a6a399">70%</text>
                    <line x1="30" y1="100" x2="420" y2="100" stroke="#f0eee6" strokeWidth="1" />
                    <text x="25" y="104" textAnchor="end" fontSize="10" fill="#a6a399">40%</text>
                    <line x1="30" y1="140" x2="420" y2="140" stroke="#e8e6dc" strokeWidth="1" />
                    <text x="25" y="144" textAnchor="end" fontSize="10" fill="#a6a399">0%</text>

                    {/* Plot Points & Lines */}
                    {(() => {
                      const count = scoreTrend.length;
                      const xStep = count > 1 ? (380 / (count - 1)) : 190;
                      const pointsScore = scoreTrend.map((pt, i) => {
                        const px = count === 1 ? 210 : 35 + i * xStep;
                        const py = 140 - (Math.max(0, Math.min(100, pt.percentage)) * 1.2);
                        return `${px},${py}`;
                      }).join(' ');

                      const pointsAcc = scoreTrend.map((pt, i) => {
                        const px = count === 1 ? 210 : 35 + i * xStep;
                        const py = 140 - (Math.max(0, Math.min(100, pt.accuracy)) * 1.2);
                        return `${px},${py}`;
                      }).join(' ');

                      return (
                        <g>
                          {count > 1 && (
                            <>
                              <polyline fill="none" stroke="#c96442" strokeWidth="2.5" points={pointsScore} />
                              <polyline fill="none" stroke="#10b981" strokeWidth="2" strokeDasharray="4,4" points={pointsAcc} />
                            </>
                          )}
                          {scoreTrend.map((pt, i) => {
                            const px = count === 1 ? 210 : 35 + i * xStep;
                            const pyScore = 140 - (Math.max(0, Math.min(100, pt.percentage)) * 1.2);
                            const pyAcc = 140 - (Math.max(0, Math.min(100, pt.accuracy)) * 1.2);
                            return (
                              <g key={pt.attemptId}>
                                <circle cx={px} cy={pyScore} r="4" fill="#c96442" stroke="#ffffff" strokeWidth="2" />
                                <circle cx={px} cy={pyAcc} r="3" fill="#10b981" stroke="#ffffff" strokeWidth="1.5" />
                                <text x={px} y="156" textAnchor="middle" fontSize="9" fill="#6f6c63">
                                  #{i + 1}
                                </text>
                              </g>
                            );
                          })}
                        </g>
                      );
                    })()}
                  </svg>
                  <div style={styles.chartLegend}>
                    <span style={{ fontSize: '12px', color: '#9a4a31', marginRight: '16px' }}>
                      <span style={{ display: 'inline-block', width: '12px', height: '3px', backgroundColor: '#c96442', verticalAlign: 'middle', marginRight: '4px' }}></span>
                      Score %
                    </span>
                    <span style={{ fontSize: '12px', color: '#065f46' }}>
                      <span style={{ display: 'inline-block', width: '12px', height: '2px', borderTop: '2px dashed #10b981', verticalAlign: 'middle', marginRight: '4px' }}></span>
                      Accuracy %
                    </span>
                  </div>
                  {!hasEnoughTrendData && (
                    <div style={styles.infoBadge}>
                      <i className="fa-solid fa-circle-info" style={{ marginRight: '6px' }}></i>
                      Take at least 3 mocks to establish a stable performance trend line.
                    </div>
                  )}
                </div>
              ) : (
                <div style={styles.emptyState}>Complete test attempts to view your score trend.</div>
              )}
            </div>
          </div>

          {/* Highlights: Best, Worst & Most Skipped Topics */}
          {topicsSummary && (topicsSummary.bestTopic || topicsSummary.worstTopic || topicsSummary.mostSkippedTopic) && (
            <div style={styles.highlightGrid}>
              {topicsSummary.bestTopic && (
                <div style={{ ...styles.highlightCard, borderLeft: '4px solid #10b981' }}>
                  <div style={styles.highlightHeader}>
                    <i className="fa-solid fa-star" style={{ color: '#10b981', marginRight: '6px' }}></i>
                    <strong>Strongest Topic</strong>
                  </div>
                  <div style={styles.highlightTitle}>{topicsSummary.bestTopic.topic}</div>
                  <div style={styles.highlightSubject}>{topicsSummary.bestTopic.subject}</div>
                  <div style={styles.highlightStat}>
                    <span style={{ color: '#059669', fontWeight: 'bold' }}>{topicsSummary.bestTopic.accuracy}% accuracy</span> ({topicsSummary.bestTopic.attempted} attempted)
                  </div>
                </div>
              )}

              {topicsSummary.worstTopic && (
                <div style={{ ...styles.highlightCard, borderLeft: '4px solid #ef4444' }}>
                  <div style={styles.highlightHeader}>
                    <i className="fa-solid fa-triangle-exclamation" style={{ color: '#ef4444', marginRight: '6px' }}></i>
                    <strong>Needs Focus</strong>
                  </div>
                  <div style={styles.highlightTitle}>{topicsSummary.worstTopic.topic}</div>
                  <div style={styles.highlightSubject}>{topicsSummary.worstTopic.subject}</div>
                  <div style={styles.highlightStat}>
                    <span style={{ color: '#dc2626', fontWeight: 'bold' }}>{topicsSummary.worstTopic.accuracy}% accuracy</span> ({topicsSummary.worstTopic.attempted} attempted)
                  </div>
                </div>
              )}

              {topicsSummary.mostSkippedTopic && (
                <div style={{ ...styles.highlightCard, borderLeft: '4px solid #f59e0b' }}>
                  <div style={styles.highlightHeader}>
                    <i className="fa-solid fa-forward" style={{ color: '#f59e0b', marginRight: '6px' }}></i>
                    <strong>Most Skipped Topic</strong>
                  </div>
                  <div style={styles.highlightTitle}>{topicsSummary.mostSkippedTopic.topic}</div>
                  <div style={styles.highlightSubject}>{topicsSummary.mostSkippedTopic.subject}</div>
                  <div style={styles.highlightStat}>
                    <span style={{ color: '#d97706', fontWeight: 'bold' }}>{topicsSummary.mostSkippedTopic.skipRate}% skip rate</span> ({topicsSummary.mostSkippedTopic.totalQuestions} questions)
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Section: Subject-Wise Breakdown Table */}
          <div style={styles.card}>
            <h3 style={styles.cardTitle}>
              <i className="fa-solid fa-book-open" style={{ color: '#c96442', marginRight: '8px' }}></i>
              Subject Breakdown
            </h3>
            <p style={styles.cardSub}>Aggregated performance across all submitted attempts</p>

            {subjects && subjects.length > 0 ? (
              <div style={styles.tableWrapper}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>Subject</th>
                      <th style={styles.thCenter}>Questions Seen</th>
                      <th style={styles.thCenter}>Attempted</th>
                      <th style={styles.thCenter}>Attempt Rate</th>
                      <th style={styles.thCenter}>Accuracy</th>
                      <th style={styles.thCenter}>Avg Time / Q</th>
                      <th style={styles.thCenter}>Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subjects.map((s) => (
                      <tr key={s.subject} style={styles.tr}>
                        <td style={styles.tdBold}>{s.subject}</td>
                        <td style={styles.tdCenter}>{s.totalQuestions}</td>
                        <td style={styles.tdCenter}>{s.attempted} ({s.correct} ✓ / {s.incorrect} ✗)</td>
                        <td style={styles.tdCenter}>
                          <div style={styles.progressContainer}>
                            <div style={{ ...styles.progressBar, width: `${s.attemptRate}%`, backgroundColor: '#d97757' }}></div>
                          </div>
                          <span style={styles.progressText}>{s.attemptRate}%</span>
                        </td>
                        <td style={styles.tdCenter}>
                          <span style={s.accuracy >= 70 ? styles.badgeSuccess : s.accuracy >= 50 ? styles.badgeWarning : styles.badgeDanger}>
                            {s.accuracy}%
                          </span>
                        </td>
                        <td style={styles.tdCenter}>{s.avgTimePerQuestion}s</td>
                        <td style={styles.tdCenter}>
                          {s.hasEnoughData ? (
                            <span style={styles.badgeReliable}>Reliable ({s.totalQuestions} Qs)</span>
                          ) : (
                            <span style={styles.badgeSmallSample} title="Less than 5 questions - small sample size">
                              Small sample (&lt;5 Qs)
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={styles.emptyState}>No subject responses recorded yet.</div>
            )}
          </div>

          {/* Section: Re-attempt Improvements (First vs Latest) */}
          <div style={styles.card}>
            <h3 style={styles.cardTitle}>
              <i className="fa-solid fa-arrow-trend-up" style={{ color: '#10b981', marginRight: '8px' }}></i>
              Re-attempt Improvement (First vs Latest)
            </h3>
            <p style={styles.cardSub}>Gain in marks and percentage on tests you practiced more than once</p>

            {improvements && improvements.length > 0 ? (
              <div style={styles.tableWrapper}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>Mock Test</th>
                      <th style={styles.thCenter}>Retakes</th>
                      <th style={styles.thCenter}>First Score</th>
                      <th style={styles.thCenter}>Latest Score</th>
                      <th style={styles.thCenter}>Improvement Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {improvements.map((imp) => {
                      const isPositive = imp.deltaPct > 0;
                      const isNeutral = imp.deltaPct === 0;
                      return (
                        <tr key={imp.testId} style={styles.tr}>
                          <td style={styles.tdBold}>
                            {imp.testTitle}
                            <div style={{ fontSize: '11px', color: '#a6a399', fontWeight: 'normal' }}>{imp.testId}</div>
                          </td>
                          <td style={styles.tdCenter}>
                            <span style={styles.pillBadge}>{imp.attemptsCount} attempts</span>
                          </td>
                          <td style={styles.tdCenter}>
                            <div>{imp.firstScore} pts ({imp.firstPct}%)</div>
                            <div style={{ fontSize: '11px', color: '#a6a399' }}>{imp.firstDate}</div>
                          </td>
                          <td style={styles.tdCenter}>
                            <div style={{ fontWeight: '600' }}>{imp.latestScore} pts ({imp.latestPct}%)</div>
                            <div style={{ fontSize: '11px', color: '#a6a399' }}>{imp.latestDate}</div>
                          </td>
                          <td style={styles.tdCenter}>
                            <span style={isPositive ? styles.badgeSuccess : isNeutral ? styles.badgeNeutral : styles.badgeDanger}>
                              {isPositive ? `+${imp.deltaPct}%` : `${imp.deltaPct}%`}
                              {isPositive && <i className="fa-solid fa-arrow-up" style={{ marginLeft: '4px' }}></i>}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={styles.emptyState}>
                <i className="fa-solid fa-rotate" style={{ marginRight: '6px' }}></i>
                No re-attempted tests yet. Retaking tests will track your score gains here.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: GROUP LEADERBOARD & BENCHMARKS */}
      {activeTab === 'leaderboard' && (
        <div style={styles.tabContent}>
          {/* Me vs Group Comparison Banner */}
          {meVsGroupData && (
            <div style={styles.benchmarkBanner}>
              <div style={styles.bannerHeader}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px', color: '#1e3a8a' }}>
                    <i className="fa-solid fa-users" style={{ marginRight: '8px' }}></i>
                    Study Group Benchmark
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#d97757' }}>
                    Calculated using each member's single best attempt per mock
                  </p>
                </div>
                <div style={styles.percentilePill}>
                  <i className="fa-solid fa-ranking-star" style={{ marginRight: '6px' }}></i>
                  Your Percentile: <strong>{typeof meVsGroupData.percentileRank === 'number' ? `${meVsGroupData.percentileRank}%` : 'Not enough data (<3 peers)'}</strong>
                </div>
              </div>

              <div style={styles.benchmarkMetricsGrid}>
                <div style={styles.metricItem}>
                  <div style={styles.metricLabel}>Your Average Score</div>
                  <div style={{ ...styles.metricVal, color: '#c96442' }}>{meVsGroupData.myAvgPct}%</div>
                </div>
                <div style={styles.metricItem}>
                  <div style={styles.metricLabel}>Group Average</div>
                  <div style={styles.metricVal}>{meVsGroupData.groupAvgPct}%</div>
                </div>
                <div style={styles.metricItem}>
                  <div style={styles.metricLabel}>Group Topper</div>
                  <div style={{ ...styles.metricVal, color: '#059669' }}>{meVsGroupData.groupTopperPct}%</div>
                </div>
                <div style={styles.metricItem}>
                  <div style={styles.metricLabel}>Active Peers</div>
                  <div style={styles.metricVal}>{meVsGroupData.totalCandidates} candidates</div>
                </div>
              </div>

              {/* Subject vs Group Comparison Cards */}
              {meVsGroupData.subjectComparison && meVsGroupData.subjectComparison.length > 0 && (
                <div style={{ marginTop: '1.25rem' }}>
                  <h4 style={{ fontSize: '14px', color: '#1e3a8a', marginBottom: '8px' }}>Subject Accuracy vs Group</h4>
                  <div style={styles.subjectCompareGrid}>
                    {meVsGroupData.subjectComparison.map((sc) => {
                      const diff = sc.myAccuracy !== null ? Number((sc.myAccuracy - sc.groupAccuracy).toFixed(1)) : null;
                      return (
                        <div key={sc.subject} style={styles.subjectCompareCard}>
                          <div style={{ fontWeight: '600', color: '#2b2a27', fontSize: '13px' }}>{sc.subject}</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '12px' }}>
                            <span>You: <strong>{sc.myAccuracy !== null ? `${sc.myAccuracy}%` : 'N/A'}</strong></span>
                            <span style={{ color: '#6f6c63' }}>Group: {sc.groupAccuracy}%</span>
                          </div>
                          {diff !== null && (
                            <div style={{ marginTop: '4px', fontSize: '11px', color: diff >= 0 ? '#059669' : '#dc2626' }}>
                              {diff >= 0 ? `+${diff}% vs group` : `${diff}% vs group`}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Overall Group Leaderboard */}
          <div style={styles.card}>
            <div style={styles.leaderboardToolbar}>
              <div>
                <h3 style={styles.cardTitle}>
                  <i className="fa-solid fa-medal" style={{ color: '#eab308', marginRight: '8px' }}></i>
                  Overall Study Group Leaderboard
                </h3>
                <p style={styles.cardSub}>Ranked by average score % across best attempts (tie-break: lower time)</p>
              </div>

              <div style={styles.filterGroup}>
                <label style={{ fontSize: '13px', color: '#5c5a52', marginRight: '8px' }}>Minimum Tests:</label>
                <select
                  value={minTests}
                  onChange={(e) => setMinTests(Number(e.target.value))}
                  style={styles.selectInput}
                >
                  <option value={1}>1+ test</option>
                  <option value={3}>3+ tests (Standard)</option>
                  <option value={5}>5+ tests</option>
                  <option value={10}>10+ tests</option>
                </select>
              </div>
            </div>

            {leaderboardData && leaderboardData.length > 0 ? (
              <div style={styles.tableWrapper}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.thCenter}>Rank</th>
                      <th style={styles.th}>Candidate</th>
                      <th style={styles.thCenter}>Tests Completed</th>
                      <th style={styles.thCenter}>Avg Score %</th>
                      <th style={styles.thCenter}>Avg Accuracy</th>
                      <th style={styles.thCenter}>Total Practice Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboardData.map((cand, idx) => {
                      const isTop3 = cand.rank <= 3;
                      const badgeColor = cand.rank === 1 ? '#fbbf24' : cand.rank === 2 ? '#a6a399' : cand.rank === 3 ? '#d97706' : '#e8e6dc';
                      return (
                        <tr key={`${cand.displayName}_${idx}`} style={styles.tr}>
                          <td style={styles.tdCenter}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              backgroundColor: badgeColor,
                              color: isTop3 ? '#2b2a27' : '#5c5a52',
                              fontWeight: 'bold',
                              fontSize: '13px',
                            }}>
                              {cand.rank}
                            </span>
                          </td>
                          <td style={styles.tdBold}>
                            {cand.displayName} {cand.isMe && <span style={{ color: '#c96442', fontSize: '11px' }}>(You)</span>}
                          </td>
                          <td style={styles.tdCenter}>{cand.testsCompleted}</td>
                          <td style={styles.tdCenter}>
                            <span style={{ fontWeight: 'bold', color: '#9a4a31' }}>{cand.avgPercentage}%</span>
                          </td>
                          <td style={styles.tdCenter}>
                            <span style={cand.avgAccuracy >= 70 ? styles.badgeSuccess : styles.badgeNeutral}>
                              {cand.avgAccuracy}%
                            </span>
                          </td>
                          <td style={styles.tdCenter}>
                            {Math.floor(cand.totalTimeSeconds / 3600)}h {Math.round((cand.totalTimeSeconds % 3600) / 60)}m
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={styles.emptyState}>
                No candidates have met the qualification criteria of {minTests} completed mock tests yet.
              </div>
            )}
          </div>

          {/* Per-Mock Leaderboard Lookup */}
          <div style={styles.card}>
            <h3 style={styles.cardTitle}>
              <i className="fa-solid fa-list-ol" style={{ color: '#c96442', marginRight: '8px' }}></i>
              Per-Mock Leaderboard Lookup
            </h3>
            <p style={styles.cardSub}>Inspect candidate standings for any specific mock test</p>

            <div style={{ display: 'flex', gap: '8px', maxWidth: '400px', margin: '1rem 0' }}>
              <input
                type="text"
                placeholder="Enter Mock Test ID (e.g. OLIVEBOARD_10)"
                value={selectedMockId}
                onChange={(e) => setSelectedMockId(e.target.value)}
                style={styles.textInput}
              />
              <button
                onClick={() => handleFetchMockLeaderboard(selectedMockId)}
                style={styles.btnPrimary}
              >
                Lookup
              </button>
            </div>

            {mockLeaderboard && mockLeaderboard.length > 0 && (
              <div style={styles.tableWrapper}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.thCenter}>Rank</th>
                      <th style={styles.th}>Candidate</th>
                      <th style={styles.thCenter}>Score</th>
                      <th style={styles.thCenter}>Percentage</th>
                      <th style={styles.thCenter}>Accuracy</th>
                      <th style={styles.thCenter}>Time Taken</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mockLeaderboard.map((m, idx) => (
                      <tr key={`${m.displayName}_${idx}`} style={styles.tr}>
                        <td style={styles.tdCenter}>
                          <strong>#{m.rank}</strong>
                        </td>
                        <td style={styles.tdBold}>
                          {m.displayName} {m.isMe && <span style={{ color: '#c96442', fontSize: '11px' }}>(You)</span>}
                        </td>
                        <td style={styles.tdCenter}>{m.total_score} / {m.max_possible_score}</td>
                        <td style={styles.tdCenter}>
                          <span style={{ fontWeight: 'bold', color: '#c96442' }}>{m.percentage}%</span>
                        </td>
                        <td style={styles.tdCenter}>{m.accuracy_pct}%</td>
                        <td style={styles.tdCenter}>{Math.round(m.time_taken_seconds / 60)} min</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {mockLeaderboard && mockLeaderboard.length === 0 && (
              <div style={styles.emptyState}>No completed attempts found for "{selectedMockId}".</div>
            )}
          </div>
        </div>
      )}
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
  tabBar: {
    display: 'flex',
    gap: '8px',
    borderBottom: '2px solid #e8e6dc',
    marginBottom: '1.5rem',
  },
  tabActive: {
    padding: '10px 18px',
    fontSize: '14px',
    fontWeight: '600',
    color: '#c96442',
    backgroundColor: '#fbeee8',
    border: 'none',
    borderBottom: '2px solid #c96442',
    cursor: 'pointer',
    borderRadius: '6px 6px 0 0',
  },
  tabInactive: {
    padding: '10px 18px',
    fontSize: '14px',
    fontWeight: '500',
    color: '#5c5a52',
    backgroundColor: 'transparent',
    border: 'none',
    cursor: 'pointer',
    borderRadius: '6px 6px 0 0',
  },
  tabContent: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  kpiGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: '1rem',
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
  chartsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
    gap: '1.25rem',
  },
  card: {
    backgroundColor: '#ffffff',
    padding: '1.25rem',
    borderRadius: '8px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
    border: '1px solid #e8e6dc',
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
  chartLegend: {
    display: 'flex',
    justifyContent: 'center',
    gap: '12px',
    marginTop: '8px',
  },
  infoBadge: {
    marginTop: '8px',
    padding: '6px 10px',
    backgroundColor: '#f0eee6',
    borderRadius: '4px',
    fontSize: '11px',
    color: '#6f6c63',
    textAlign: 'center',
  },
  highlightGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
    gap: '1rem',
  },
  highlightCard: {
    backgroundColor: '#ffffff',
    padding: '1rem',
    borderRadius: '6px',
    boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
    border: '1px solid #e8e6dc',
  },
  highlightHeader: {
    fontSize: '12px',
    color: '#6f6c63',
    marginBottom: '6px',
  },
  highlightTitle: {
    fontSize: '15px',
    fontWeight: '700',
    color: '#1f1e1d',
  },
  highlightSubject: {
    fontSize: '12px',
    color: '#5c5a52',
    marginBottom: '6px',
  },
  highlightStat: {
    fontSize: '13px',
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
  progressContainer: {
    width: '60px',
    height: '6px',
    backgroundColor: '#e8e6dc',
    borderRadius: '3px',
    display: 'inline-block',
    verticalAlign: 'middle',
    marginRight: '6px',
  },
  progressBar: {
    height: '100%',
    borderRadius: '3px',
  },
  progressText: {
    fontSize: '11px',
    color: '#6f6c63',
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
  badgeReliable: {
    padding: '2px 6px',
    borderRadius: '4px',
    backgroundColor: '#e0f2fe',
    color: '#0369a1',
    fontSize: '11px',
    fontWeight: '500',
  },
  badgeSmallSample: {
    padding: '2px 6px',
    borderRadius: '4px',
    backgroundColor: '#fef9c3',
    color: '#854d0e',
    fontSize: '11px',
    fontWeight: '500',
  },
  pillBadge: {
    padding: '2px 8px',
    borderRadius: '12px',
    backgroundColor: '#f0eee6',
    color: '#5c5a52',
    fontSize: '11px',
  },
  benchmarkBanner: {
    backgroundColor: '#fbeee8',
    borderRadius: '8px',
    padding: '1.25rem',
    border: '1px solid #bfdbfe',
  },
  bannerHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    marginBottom: '1rem',
  },
  percentilePill: {
    padding: '6px 14px',
    backgroundColor: '#c96442',
    color: '#ffffff',
    borderRadius: '20px',
    fontSize: '14px',
    boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
  },
  benchmarkMetricsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '10px',
  },
  metricItem: {
    backgroundColor: '#ffffff',
    padding: '10px',
    borderRadius: '6px',
    textAlign: 'center',
  },
  metricLabel: {
    fontSize: '11px',
    color: '#6f6c63',
  },
  metricVal: {
    fontSize: '18px',
    fontWeight: '700',
    color: '#2b2a27',
    marginTop: '2px',
  },
  subjectCompareGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '8px',
  },
  subjectCompareCard: {
    backgroundColor: '#ffffff',
    padding: '8px 12px',
    borderRadius: '6px',
    border: '1px solid #f5dcd0',
  },
  leaderboardToolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    marginBottom: '1rem',
  },
  filterGroup: {
    display: 'flex',
    alignItems: 'center',
  },
  selectInput: {
    padding: '6px 10px',
    borderRadius: '6px',
    border: '1px solid #d6d3c6',
    fontSize: '13px',
    backgroundColor: '#ffffff',
  },
  textInput: {
    flex: 1,
    padding: '8px 12px',
    borderRadius: '6px',
    border: '1px solid #d6d3c6',
    fontSize: '13px',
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
