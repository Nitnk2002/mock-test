import React, { useState, useEffect } from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { sanitizeHtml } from '../utils/sanitizeHtml';

export default function ResultPage({ attemptId, onBackToLibrary, onRetakeTest }) {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState('scorecard'); // 'scorecard' | 'review'
  const [resultData, setResultData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Review tab state
  const [reviewFilter, setReviewFilter] = useState('all'); // 'all' | 'correct' | 'wrong' | 'skipped' | 'marked'
  const [selectedSection, setSelectedSection] = useState('');
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewData, setReviewData] = useState(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewLang, setReviewLang] = useState('en'); // 'en' | 'hi'

  // 1. Fetch Scorecard Data
  useEffect(() => {
    let isMounted = true;
    async function loadResult() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/attempts/${attemptId}/result`);
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || 'Failed to load attempt result');
        }
        const data = await res.json();
        if (isMounted) setResultData(data);
      } catch (err) {
        if (isMounted) setError(err.message);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadResult();
    return () => { isMounted = false; };
  }, [attemptId]);

  // 2. Fetch Review Questions Data
  useEffect(() => {
    if (activeTab !== 'review') return;

    let isMounted = true;
    async function loadReview() {
      setReviewLoading(true);
      try {
        const params = new URLSearchParams({
          page: reviewPage,
          limit: 10,
          filter: reviewFilter,
        });
        if (selectedSection) params.append('section', selectedSection);

        const res = await fetch(`/api/attempts/${attemptId}/review?${params.toString()}`);
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || 'Failed to load review questions');
        }
        const data = await res.json();
        if (isMounted) setReviewData(data);
      } catch (err) {
        console.warn('Failed to load review:', err);
      } finally {
        if (isMounted) setReviewLoading(false);
      }
    }
    loadReview();
    return () => { isMounted = false; };
  }, [attemptId, activeTab, reviewFilter, selectedSection, reviewPage]);

  // Handle bookmark toggle inside Review
  const handleToggleBookmark = async (testId, questionIndex) => {
    try {
      const res = await fetch('/api/bookmarks/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testId, questionIndex }),
      });
      if (res.ok) {
        const data = await res.json();
        // Update local state in reviewData
        setReviewData((prev) => {
          if (!prev) return prev;
          const updatedQs = prev.questions.map((q) => {
            if (q.index === questionIndex) {
              return { ...q, isBookmarked: data.bookmarked };
            }
            return q;
          });
          const updatedPalette = prev.palette ? prev.palette.map((p) => {
            if (p.index === questionIndex) {
              return { ...p, isBookmarked: data.bookmarked };
            }
            return p;
          }) : [];
          const bookmarkedCount = updatedPalette.filter((p) => p.isBookmarked).length;
          return {
            ...prev,
            questions: updatedQs,
            palette: updatedPalette,
            summary: { ...prev.summary, bookmarked: bookmarkedCount },
          };
        });
      }
    } catch (err) {
      console.warn('Bookmark toggle error:', err);
    }
  };

  const handleJumpToQuestion = (targetIndex) => {
    if (reviewFilter !== 'all') {
      setReviewFilter('all');
    }
    const questionsPerPage = 10;
    const targetPage = Math.ceil(targetIndex / questionsPerPage);
    setReviewPage(targetPage);
  };

  // Typeset MathJax whenever review data changes
  useEffect(() => {
    if (activeTab === 'review' && window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise().catch(() => {});
    }
  }, [activeTab, reviewData, reviewLang]);

  const formatSeconds = (sec) => {
    if (!sec) return '0s';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '32px', color: '#c96442' }}></i>
        <p style={{ marginTop: '1rem', color: '#5c5a52' }}>Computing Scorecard & Analysis...</p>
      </div>
    );
  }

  if (error || !resultData) {
    return (
      <div style={styles.errorContainer}>
        <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '36px', color: '#dc2626' }}></i>
        <h3 style={{ margin: '1rem 0 0.5rem 0', color: '#1f1e1d' }}>Unable to Load Scorecard</h3>
        <p style={{ color: '#5c5a52', maxWidth: '420px', textAlign: 'center' }}>{error}</p>
        <button onClick={onBackToLibrary} style={styles.backBtn}>
          Back to Test Library
        </button>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      {/* Top Navigation */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <button onClick={onBackToLibrary} style={styles.backNavBtn} title="Back to Library">
            <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i>
            Library
          </button>
          <div>
            <h1 style={styles.headerTitle}>{resultData.testTitle}</h1>
            <span style={styles.headerSubtitle}>
              Submitted on {new Date(resultData.submittedAt || Date.now()).toLocaleDateString()} at{' '}
              {new Date(resultData.submittedAt || Date.now()).toLocaleTimeString()}
            </span>
          </div>
        </div>

        {/* Tab Switcher & Theme Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={styles.tabBar}>
            <button
              onClick={() => setActiveTab('scorecard')}
              style={activeTab === 'scorecard' ? styles.tabBtnActive : styles.tabBtn}
            >
              <i className="fa-solid fa-chart-pie" style={{ marginRight: '6px' }}></i>
              Scorecard
            </button>
            <button
              onClick={() => { setActiveTab('review'); setReviewPage(1); }}
              style={activeTab === 'review' ? styles.tabBtnActive : styles.tabBtn}
            >
              <i className="fa-solid fa-book-open" style={{ marginRight: '6px' }}></i>
              Review & Solutions
            </button>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            style={styles.themeToggleBtn}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            aria-label="Toggle theme"
            id="result-theme-toggle-btn"
          >
            <i className={theme === 'dark' ? "fa-solid fa-sun" : "fa-solid fa-moon"}></i>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main style={styles.main}>
        {activeTab === 'scorecard' && (
          <div style={styles.scorecardContainer}>
            {/* Hero Score Box */}
            <div style={styles.heroBox}>
              <div style={styles.heroMain}>
                <span style={styles.heroLabel}>Total Score</span>
                <div style={styles.heroScoreRow}>
                  <span style={styles.heroScoreNum}>{resultData.totalScore}</span>
                  <span style={styles.heroMaxMarks}>/ {resultData.maxMarks}</span>
                </div>
                {resultData.qualifyingScore !== null && resultData.qualifyingScore !== undefined && (
                  <div style={styles.qualifyingBadge}>
                    <i className="fa-solid fa-shield-halved" style={{ marginRight: '4px' }}></i>
                    Qualifying Score (Computer Knowledge): <strong>{resultData.qualifyingScore}</strong>
                  </div>
                )}
              </div>

              {/* Group Benchmark */}
              <div style={styles.benchmarkBox}>
                <h4 style={styles.benchmarkHeading}>
                  <i className="fa-solid fa-users" style={{ marginRight: '6px', color: '#c96442' }}></i>
                  Study Group Benchmark
                </h4>
                <div style={styles.benchmarkGrid}>
                  <div style={styles.benchmarkItem}>
                    <span style={styles.benchmarkLabel}>Group Average:</span>
                    <strong style={styles.benchmarkVal}>{resultData.benchmark?.averageScore ?? 'N/A'}</strong>
                  </div>
                  <div style={styles.benchmarkItem}>
                    <span style={styles.benchmarkLabel}>Group Highest:</span>
                    <strong style={styles.benchmarkVal}>{resultData.benchmark?.highestScore ?? 'N/A'}</strong>
                  </div>
                  <div style={styles.benchmarkItem}>
                    <span style={styles.benchmarkLabel}>Attempts Recorded:</span>
                    <strong style={styles.benchmarkVal}>{resultData.benchmark?.totalAttempts ?? 1}</strong>
                  </div>
                </div>
                <div style={styles.percentileRow}>
                  <span>Group Rank:</span>
                  <span style={styles.percentilePill}>
                    Top {resultData.benchmark?.percentileRank ?? 100}%
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Metrics Grid */}
            <div style={styles.metricsGrid}>
              <div style={styles.metricCard}>
                <div style={{ ...styles.metricIconWrap, backgroundColor: '#f5dcd0', color: '#b5573a' }}>
                  <i className="fa-solid fa-bullseye"></i>
                </div>
                <div>
                  <span style={styles.metricCardLabel}>Accuracy</span>
                  <h3 style={styles.metricCardValue}>{resultData.accuracy}%</h3>
                  <span style={styles.metricCardSub}>{resultData.correctCount} of {resultData.attemptedCount} attempted</span>
                </div>
              </div>

              <div style={styles.metricCard}>
                <div style={{ ...styles.metricIconWrap, backgroundColor: '#fef3c7', color: '#b45309' }}>
                  <i className="fa-solid fa-list-check"></i>
                </div>
                <div>
                  <span style={styles.metricCardLabel}>Attempt Rate</span>
                  <h3 style={styles.metricCardValue}>{resultData.attemptRate}%</h3>
                  <span style={styles.metricCardSub}>{resultData.attemptedCount} of {resultData.playableQuestions} Qs</span>
                </div>
              </div>

              <div style={styles.metricCard}>
                <div style={{ ...styles.metricIconWrap, backgroundColor: '#dcfce7', color: '#15803d' }}>
                  <i className="fa-solid fa-circle-check"></i>
                </div>
                <div>
                  <span style={styles.metricCardLabel}>Correct Answers</span>
                  <h3 style={{ ...styles.metricCardValue, color: '#15803d' }}>{resultData.correctCount}</h3>
                  <span style={styles.metricCardSub}>+{resultData.positiveMarks} marks gained</span>
                </div>
              </div>

              <div style={styles.metricCard}>
                <div style={{ ...styles.metricIconWrap, backgroundColor: '#fee2e2', color: '#dc2626' }}>
                  <i className="fa-solid fa-circle-xmark"></i>
                </div>
                <div>
                  <span style={styles.metricCardLabel}>Wrong Answers</span>
                  <h3 style={{ ...styles.metricCardValue, color: '#dc2626' }}>{resultData.incorrectCount}</h3>
                  <span style={styles.metricCardSub}>-{Math.abs(resultData.negativeMarksLost || 0)} negative marks lost</span>
                </div>
              </div>

              <div style={styles.metricCard}>
                <div style={{ ...styles.metricIconWrap, backgroundColor: '#ede9fe', color: '#6d28d9' }}>
                  <i className="fa-solid fa-clock"></i>
                </div>
                <div>
                  <span style={styles.metricCardLabel}>Total Time Used</span>
                  <h3 style={styles.metricCardValue}>{formatSeconds(resultData.totalTimeUsed)}</h3>
                  <span style={styles.metricCardSub}>
                    Avg {resultData.attemptedCount > 0 ? formatSeconds(resultData.totalTimeUsed / resultData.attemptedCount) : '0s'} / attempted Q
                  </span>
                </div>
              </div>
            </div>

            {/* Section-Wise Breakdown Table */}
            <div style={styles.sectionCard}>
              <h3 style={styles.sectionTitle}>
                <i className="fa-solid fa-layer-group" style={{ marginRight: '8px', color: '#c96442' }}></i>
                Section-wise Performance Analysis
              </h3>
              <div style={styles.tableResponsive}>
                <table style={styles.table}>
                  <thead>
                    <tr style={styles.tableHeadRow}>
                      <th style={styles.th}>Section Name</th>
                      <th style={styles.thCenter}>Score</th>
                      <th style={styles.thCenter}>Correct</th>
                      <th style={styles.thCenter}>Wrong</th>
                      <th style={styles.thCenter}>Skipped</th>
                      <th style={styles.thCenter}>Accuracy</th>
                      <th style={styles.thCenter}>Time Spent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultData.sections && resultData.sections.length > 0 ? (
                      resultData.sections.map((sec, idx) => (
                        <tr key={idx} style={styles.tableRow}>
                          <td style={styles.tdSectionName}>
                            <strong>{sec.name}</strong>
                            {sec.isQualifying && (
                              <span style={styles.qualifyingSectionTag}>Qualifying</span>
                            )}
                          </td>
                          <td style={{ ...styles.tdCenter, fontWeight: '700', color: sec.score >= 0 ? '#15803d' : '#dc2626' }}>
                            {sec.score}
                          </td>
                          <td style={{ ...styles.tdCenter, color: '#15803d', fontWeight: '600' }}>
                            {sec.correct}
                          </td>
                          <td style={{ ...styles.tdCenter, color: '#dc2626', fontWeight: '600' }}>
                            {sec.incorrect}
                          </td>
                          <td style={{ ...styles.tdCenter, color: '#6f6c63' }}>
                            {sec.unattempted}
                          </td>
                          <td style={{ ...styles.tdCenter, fontWeight: '600' }}>
                            {sec.accuracyPct}%
                          </td>
                          <td style={styles.tdCenter}>
                            {formatSeconds(sec.timeSpentSeconds)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="7" style={{ textAlign: 'center', padding: '1rem', color: '#6f6c63' }}>
                          No section breakdown available for this mock test.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Action Bar */}
            <div style={styles.actionFooter}>
              <button
                onClick={() => { setActiveTab('review'); setReviewPage(1); }}
                style={styles.actionBtnPrimary}
              >
                <i className="fa-solid fa-book-open" style={{ marginRight: '8px' }}></i>
                Review Questions & Solutions
              </button>
              {onRetakeTest && (
                <button
                  onClick={() => onRetakeTest(resultData.testId)}
                  style={styles.actionBtnSecondary}
                >
                  <i className="fa-solid fa-rotate-right" style={{ marginRight: '8px' }}></i>
                  Attempt Again
                </button>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Question Review & Solutions */}
        {activeTab === 'review' && (
          <div style={styles.reviewContainer}>
            {/* Colored Review Palette */}
            {reviewData?.palette && reviewData.palette.length > 0 && (
              <div style={styles.reviewPaletteBox}>
                <div style={styles.paletteHeader}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <i className="fa-solid fa-table-cells" style={{ color: '#c96442', fontSize: '18px' }}></i>
                    <strong style={{ fontSize: '0.95rem', color: '#1f1e1d' }}>Question Review Palette</strong>
                  </div>
                  <div style={styles.paletteLegendRow}>
                    <span style={styles.legendDotGreen}>● Correct</span>
                    <span style={styles.legendDotRed}>● Incorrect</span>
                    <span style={styles.legendDotGray}>● Unattempted</span>
                    <span style={styles.legendDotYellow}>★ Bookmarked</span>
                  </div>
                </div>
                <div style={styles.paletteButtonsGrid}>
                  {reviewData.palette.map((p) => {
                    let btnBg = '#e8e6dc';
                    let btnColor = '#3d3b36';
                    if (p.isCorrect === 1) {
                      btnBg = '#16a34a';
                      btnColor = '#ffffff';
                    } else if (p.isCorrect === 0) {
                      btnBg = '#dc2626';
                      btnColor = '#ffffff';
                    }

                    return (
                      <button
                        key={p.index}
                        onClick={() => handleJumpToQuestion(p.index)}
                        style={{
                          ...styles.paletteBtn,
                          backgroundColor: btnBg,
                          color: btnColor,
                        }}
                        title={`Question ${p.index}: ${p.isCorrect === 1 ? 'Correct' : p.isCorrect === 0 ? 'Wrong' : 'Skipped'}${p.isBookmarked ? ' (Bookmarked)' : ''}`}
                      >
                        {p.index}
                        {p.isBookmarked && <span style={styles.bookmarkDot}>★</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Filter Bar */}
            <div style={styles.reviewFilterBar}>
              <div style={styles.filterGroup}>
                <button
                  onClick={() => { setReviewFilter('all'); setReviewPage(1); }}
                  style={reviewFilter === 'all' ? styles.filterBtnActive : styles.filterBtn}
                >
                  All ({reviewData?.summary?.total ?? 0})
                </button>
                <button
                  onClick={() => { setReviewFilter('correct'); setReviewPage(1); }}
                  style={reviewFilter === 'correct' ? styles.filterBtnActiveGreen : styles.filterBtn}
                >
                  <i className="fa-solid fa-check" style={{ marginRight: '4px', color: '#15803d' }}></i>
                  Correct ({reviewData?.summary?.correct ?? 0})
                </button>
                <button
                  onClick={() => { setReviewFilter('wrong'); setReviewPage(1); }}
                  style={reviewFilter === 'wrong' ? styles.filterBtnActiveRed : styles.filterBtn}
                >
                  <i className="fa-solid fa-xmark" style={{ marginRight: '4px', color: '#dc2626' }}></i>
                  Wrong ({reviewData?.summary?.wrong ?? 0})
                </button>
                <button
                  onClick={() => { setReviewFilter('skipped'); setReviewPage(1); }}
                  style={reviewFilter === 'skipped' ? styles.filterBtnActiveGray : styles.filterBtn}
                >
                  Skipped ({reviewData?.summary?.skipped ?? 0})
                </button>
                <button
                  onClick={() => { setReviewFilter('marked'); setReviewPage(1); }}
                  style={reviewFilter === 'marked' ? styles.filterBtnActivePurple : styles.filterBtn}
                >
                  <i className="fa-solid fa-flag" style={{ marginRight: '4px', color: '#7c3aed' }}></i>
                  Marked ({reviewData?.summary?.marked ?? 0})
                </button>
                <button
                  onClick={() => { setReviewFilter('bookmarked'); setReviewPage(1); }}
                  style={reviewFilter === 'bookmarked' ? styles.filterBtnActiveYellow : styles.filterBtn}
                >
                  <i className="fa-solid fa-bookmark" style={{ marginRight: '4px', color: '#eab308' }}></i>
                  Bookmarked ({reviewData?.summary?.bookmarked ?? 0})
                </button>
              </div>

              {/* Language Switcher & Section Selector */}
              <div style={styles.filterRight}>
                {resultData.sections && resultData.sections.length > 1 && (
                  <select
                    value={selectedSection}
                    onChange={(e) => { setSelectedSection(e.target.value); setReviewPage(1); }}
                    style={styles.sectionSelect}
                  >
                    <option value="">All Sections</option>
                    {resultData.sections.map((s, i) => (
                      <option key={i} value={s.name}>{s.name}</option>
                    ))}
                  </select>
                )}

                {resultData.isBilingual && (
                  <div style={styles.langToggle}>
                    <button
                      onClick={() => setReviewLang('en')}
                      style={reviewLang === 'en' ? styles.langBtnActive : styles.langBtn}
                    >
                      EN
                    </button>
                    <button
                      onClick={() => setReviewLang('hi')}
                      style={reviewLang === 'hi' ? styles.langBtnActive : styles.langBtn}
                    >
                      HI
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Questions List */}
            {reviewLoading ? (
              <div style={styles.reviewLoading}>
                <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '28px', color: '#c96442' }}></i>
                <p style={{ marginTop: '0.75rem', color: '#6f6c63' }}>Loading questions & explanations...</p>
              </div>
            ) : reviewData && reviewData.questions && reviewData.questions.length > 0 ? (
              <div style={styles.questionsList}>
                {reviewData.questions.map((q) => {
                  const isCorrect = q.isCorrect === 1;
                  const isWrong = q.isCorrect === 0;
                  const isSkipped = q.isCorrect === null || q.userSelectedOption === null;

                  const stemHtml = reviewLang === 'hi' && q.questionHi ? q.questionHi : q.questionEn;

                  return (
                    <div key={q.index} style={styles.questionCard}>
                      {/* Question Card Header */}
                      <div style={styles.questionCardHeader}>
                        <div style={styles.qHeaderLeft}>
                          <span style={styles.qIndexBadge}>Question {q.index}</span>
                          <span style={styles.qSectionTag}>{q.sectionName}</span>
                          <span style={styles.qMarksTag}>+{q.marks} / -{Math.abs(q.negativeMarks || 0)}</span>
                        </div>
                        <div style={styles.qHeaderRight}>
                          {isCorrect && (
                            <span style={styles.statusBadgeCorrect}>
                              <i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }}></i>
                              Correct (+{q.marks})
                            </span>
                          )}
                          {isWrong && (
                            <span style={styles.statusBadgeWrong}>
                              <i className="fa-solid fa-circle-xmark" style={{ marginRight: '4px' }}></i>
                              Incorrect (-{Math.abs(q.negativeMarks || 0)})
                            </span>
                          )}
                          {isSkipped && (
                            <span style={styles.statusBadgeSkipped}>
                              <i className="fa-solid fa-circle-minus" style={{ marginRight: '4px' }}></i>
                              Unattempted (0)
                            </span>
                          )}
                          <button
                            onClick={() => handleToggleBookmark(resultData.testId, q.index)}
                            style={styles.bookmarkToggleBtn}
                            title={q.isBookmarked ? "Remove Bookmark" : "Bookmark Question"}
                          >
                            <i className={q.isBookmarked ? "fa-solid fa-bookmark" : "fa-regular fa-bookmark"} style={{ color: q.isBookmarked ? '#eab308' : '#a6a399', fontSize: '18px' }}></i>
                          </button>
                        </div>
                      </div>

                      {/* Question Stem */}
                      <div
                        className="cbt-question-content"
                        style={styles.qStem}
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(stemHtml) }}
                      />

                      {/* Options */}
                      <div style={styles.optionsGrid}>
                        {q.options && q.options.map((opt) => {
                          const isKey = Number(opt.id) === Number(q.correctOptionId);
                          const isCandidateChosen = Number(opt.id) === Number(q.userSelectedOption);
                          const optText = reviewLang === 'hi' && opt.textHi ? opt.textHi : opt.textEn;

                          let optStyle = styles.optionNeutral;
                          if (isKey) {
                            optStyle = styles.optionCorrect;
                          } else if (isCandidateChosen && !isKey) {
                            optStyle = styles.optionWrong;
                          }

                          return (
                            <div key={opt.id} style={optStyle}>
                              <div style={styles.optionPrefix}>
                                {isKey ? (
                                  <i className="fa-solid fa-check" style={{ color: '#16a34a', fontSize: '16px' }}></i>
                                ) : isCandidateChosen ? (
                                  <i className="fa-solid fa-xmark" style={{ color: '#dc2626', fontSize: '16px' }}></i>
                                ) : (
                                  <span>({String.fromCharCode(65 + Number(opt.id))})</span>
                                )}
                              </div>
                              <div
                                className="cbt-option-content"
                                style={styles.optionContent}
                                dangerouslySetInnerHTML={{ __html: sanitizeHtml(optText) }}
                              />
                              {isCandidateChosen && (
                                <span style={isKey ? styles.userChoiceBadgeGreen : styles.userChoiceBadgeRed}>
                                  Your Choice
                                </span>
                              )}
                              {isKey && !isCandidateChosen && (
                                <span style={styles.correctKeyBadge}>
                                  Correct Answer
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Solution / Explanation Box */}
                      {q.solutionHtml ? (
                        <div style={styles.solutionBox}>
                          <div style={styles.solutionHeader}>
                            <i className="fa-solid fa-lightbulb" style={{ color: '#d97706', fontSize: '18px' }}></i>
                            <h4 style={styles.solutionTitle}>Detailed Solution & Explanation</h4>
                          </div>
                          <div
                            className="solution-content"
                            style={styles.solutionContent}
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.solutionHtml) }}
                          />
                        </div>
                      ) : (
                        <div style={styles.noSolutionBox}>
                          <i className="fa-regular fa-comment-dots" style={{ marginRight: '6px' }}></i>
                          Official answer key is option ({String.fromCharCode(65 + Number(q.correctOptionId))}). Detailed editorial solution is not provided in source.
                        </div>
                      )}

                      {/* Question Meta Footer */}
                      <div style={styles.qMetaFooter}>
                        <span><i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i>Time Spent: {formatSeconds(q.timeSpentSeconds)}</span>
                        <span><i className="fa-regular fa-eye" style={{ marginRight: '4px' }}></i>Visits: {q.visitCount}</span>
                        {q.subject && <span><i className="fa-solid fa-tag" style={{ marginRight: '4px' }}></i>{q.subject}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={styles.emptyQuestions}>
                <i className="fa-solid fa-filter" style={{ fontSize: '32px', color: '#a6a399' }}></i>
                <p style={{ marginTop: '0.75rem', color: '#5c5a52' }}>No questions match the selected filter.</p>
              </div>
            )}

            {/* Pagination Controls */}
            {reviewData && reviewData.totalPages > 1 && (
              <div style={styles.paginationBar}>
                <button
                  onClick={() => setReviewPage((p) => Math.max(1, p - 1))}
                  disabled={reviewPage === 1}
                  style={reviewPage === 1 ? styles.pageNavDisabled : styles.pageNav}
                >
                  <i className="fa-solid fa-chevron-left" style={{ marginRight: '4px' }}></i>
                  Previous
                </button>
                <span style={styles.pageInfo}>
                  Page <strong>{reviewPage}</strong> of <strong>{reviewData.totalPages}</strong>
                </span>
                <button
                  onClick={() => setReviewPage((p) => Math.min(reviewData.totalPages, p + 1))}
                  disabled={reviewPage === reviewData.totalPages}
                  style={reviewPage === reviewData.totalPages ? styles.pageNavDisabled : styles.pageNav}
                >
                  Next
                  <i className="fa-solid fa-chevron-right" style={{ marginLeft: '4px' }}></i>
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
    display: 'flex',
    flexDirection: 'column',
  },
  loadingContainer: {
    minHeight: '80vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-muted)',
  },
  errorContainer: {
    minHeight: '80vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2rem',
    color: 'var(--text-main)',
  },
  backBtn: {
    marginTop: '1.25rem',
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.6rem 1.25rem',
    cursor: 'pointer',
    fontWeight: '600',
  },
  header: {
    backgroundColor: 'var(--bg-surface)',
    borderBottom: '1px solid var(--border-color)',
    padding: '0.85rem 1.75rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '1rem',
    boxShadow: 'var(--shadow-sm)',
  },
  headerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
  },
  backNavBtn: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.45rem 0.85rem',
    fontSize: '0.875rem',
    fontWeight: '500',
    color: 'var(--text-main)',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  headerTitle: {
    margin: 0,
    fontSize: '1.25rem',
    fontWeight: '700',
    color: 'var(--text-main)',
  },
  headerSubtitle: {
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
  },
  tabBar: {
    display: 'flex',
    gap: '0.5rem',
  },
  tabBtn: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.5rem 1rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    border: '1px solid var(--accent)',
    borderRadius: '6px',
    padding: '0.5rem 1rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  themeToggleBtn: {
    background: 'none',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.45rem 0.65rem',
    cursor: 'pointer',
    color: 'var(--text-main)',
    backgroundColor: 'var(--bg-subtle)',
    fontSize: '0.95rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: {
    maxWidth: '1100px',
    width: '100%',
    margin: '1.5rem auto',
    padding: '0 1rem',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  scorecardContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  heroBox: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '12px',
    border: '1px solid var(--border-color)',
    padding: '1.75rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '1.5rem',
    boxShadow: 'var(--shadow-sm)',
  },
  heroMain: {
    display: 'flex',
    flexDirection: 'column',
  },
  heroLabel: {
    fontSize: '0.9rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  heroScoreRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: '0.5rem',
    marginTop: '0.25rem',
  },
  heroScoreNum: {
    fontSize: '3.5rem',
    fontWeight: '800',
    color: 'var(--accent)',
    lineHeight: 1,
  },
  heroMaxMarks: {
    fontSize: '1.5rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
  },
  qualifyingBadge: {
    marginTop: '0.75rem',
    fontSize: '0.85rem',
    color: 'var(--success-text)',
    backgroundColor: 'var(--success-subtle)',
    border: '1px solid var(--success)',
    padding: '0.3rem 0.6rem',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
    width: 'fit-content',
  },
  benchmarkBox: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1.25rem',
    minWidth: '280px',
  },
  benchmarkHeading: {
    margin: '0 0 0.75rem 0',
    fontSize: '0.95rem',
    fontWeight: '700',
    color: 'var(--text-main)',
    display: 'flex',
    alignItems: 'center',
  },
  benchmarkGrid: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.4rem',
    fontSize: '0.875rem',
  },
  benchmarkItem: {
    display: 'flex',
    justifyContent: 'space-between',
  },
  benchmarkLabel: {
    color: 'var(--text-muted)',
  },
  benchmarkVal: {
    color: 'var(--text-main)',
  },
  percentileRow: {
    marginTop: '0.75rem',
    paddingTop: '0.75rem',
    borderTop: '1px solid var(--border-color)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '0.875rem',
    color: 'var(--text-muted)',
  },
  percentilePill: {
    backgroundColor: 'var(--accent-subtle)',
    color: 'var(--accent-text)',
    padding: '0.2rem 0.6rem',
    borderRadius: '12px',
    fontWeight: '700',
    fontSize: '0.8rem',
  },
  metricsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '1rem',
  },
  metricCard: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    padding: '1.25rem',
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    boxShadow: 'var(--shadow-sm)',
  },
  metricIconWrap: {
    width: '44px',
    height: '44px',
    borderRadius: '8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '20px',
    flexShrink: 0,
  },
  metricCardLabel: {
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
    fontWeight: '500',
  },
  metricCardValue: {
    margin: '0.15rem 0',
    fontSize: '1.4rem',
    fontWeight: '700',
    color: 'var(--text-main)',
  },
  metricCardSub: {
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
  },
  sectionCard: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '12px',
    border: '1px solid var(--border-color)',
    padding: '1.5rem',
    boxShadow: 'var(--shadow-sm)',
  },
  sectionTitle: {
    margin: '0 0 1rem 0',
    fontSize: '1.1rem',
    fontWeight: '700',
    color: 'var(--text-main)',
    display: 'flex',
    alignItems: 'center',
  },
  tableResponsive: {
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.9rem',
  },
  tableHeadRow: {
    backgroundColor: 'var(--bg-subtle)',
    borderBottom: '1px solid var(--border-color)',
  },
  th: {
    textAlign: 'left',
    padding: '0.75rem 1rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
  },
  thCenter: {
    textAlign: 'center',
    padding: '0.75rem 1rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
  },
  tableRow: {
    borderBottom: '1px solid var(--border-color)',
  },
  tdSectionName: {
    padding: '0.85rem 1rem',
    color: 'var(--text-main)',
  },
  qualifyingSectionTag: {
    marginLeft: '8px',
    backgroundColor: 'var(--accent-subtle)',
    color: 'var(--accent-text)',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.7rem',
    fontWeight: '600',
  },
  tdCenter: {
    textAlign: 'center',
    padding: '0.85rem 1rem',
    color: 'var(--text-main)',
  },
  actionFooter: {
    display: 'flex',
    gap: '1rem',
    justifyContent: 'center',
    flexWrap: 'wrap',
    marginTop: '0.5rem',
  },
  actionBtnPrimary: {
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.85rem 1.75rem',
    fontSize: '1rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    boxShadow: 'var(--shadow-sm)',
  },
  actionBtnSecondary: {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '0.85rem 1.75rem',
    fontSize: '1rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  reviewContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
  },
  reviewFilterBar: {
    backgroundColor: 'var(--bg-surface)',
    padding: '0.85rem 1.25rem',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.75rem',
  },
  filterGroup: {
    display: 'flex',
    gap: '0.5rem',
    flexWrap: 'wrap',
  },
  filterBtn: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '500',
    color: 'var(--text-muted)',
    cursor: 'pointer',
  },
  filterBtnActive: {
    backgroundColor: 'var(--accent)',
    border: '1px solid var(--accent)',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  filterBtnActiveGreen: {
    backgroundColor: '#15803d',
    border: '1px solid #15803d',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  filterBtnActiveRed: {
    backgroundColor: '#dc2626',
    border: '1px solid #dc2626',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  filterBtnActiveGray: {
    backgroundColor: '#5c5a52',
    border: '1px solid #5c5a52',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  filterBtnActivePurple: {
    backgroundColor: '#7c3aed',
    border: '1px solid #7c3aed',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  filterBtnActiveYellow: {
    backgroundColor: '#ca8a04',
    border: '1px solid #ca8a04',
    borderRadius: '6px',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  reviewPaletteBox: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    padding: '1rem 1.25rem',
    boxShadow: 'var(--shadow-sm)',
  },
  paletteHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '0.75rem',
    flexWrap: 'wrap',
    gap: '0.5rem',
  },
  paletteLegendRow: {
    display: 'flex',
    gap: '1rem',
    fontSize: '0.8rem',
    fontWeight: '600',
  },
  legendDotGreen: { color: '#16a34a' },
  legendDotRed: { color: '#dc2626' },
  legendDotGray: { color: '#6f6c63' },
  legendDotYellow: { color: '#ca8a04' },
  paletteButtonsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(36px, 1fr))',
    gap: '6px',
  },
  paletteBtn: {
    height: '36px',
    borderRadius: '6px',
    border: 'none',
    fontWeight: '700',
    fontSize: '0.8rem',
    cursor: 'pointer',
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
  },
  bookmarkDot: {
    position: 'absolute',
    top: '-3px',
    right: '1px',
    color: '#facc15',
    fontSize: '11px',
    textShadow: '0 1px 2px rgba(0,0,0,0.5)',
  },
  bookmarkToggleBtn: {
    backgroundColor: 'transparent',
    border: 'none',
    cursor: 'pointer',
    padding: '4px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '4px',
  },
  filterRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  sectionSelect: {
    padding: '0.4rem 0.75rem',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    fontSize: '0.85rem',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    cursor: 'pointer',
  },
  langToggle: {
    display: 'flex',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    overflow: 'hidden',
  },
  langBtn: {
    backgroundColor: 'var(--bg-subtle)',
    border: 'none',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
    cursor: 'pointer',
  },
  langBtnActive: {
    backgroundColor: 'var(--accent)',
    border: 'none',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
  },
  reviewLoading: {
    textAlign: 'center',
    padding: '3rem',
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
  },
  questionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
  },
  questionCard: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    padding: '1.5rem',
    boxShadow: 'var(--shadow-sm)',
  },
  questionCardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1rem',
    paddingBottom: '0.75rem',
    borderBottom: '1px solid var(--border-color)',
    flexWrap: 'wrap',
    gap: '0.5rem',
  },
  qHeaderLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  qIndexBadge: {
    fontWeight: '700',
    color: 'var(--text-main)',
    fontSize: '1rem',
  },
  qSectionTag: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
  },
  qMarksTag: {
    color: 'var(--text-muted)',
    fontSize: '0.8rem',
  },
  qHeaderRight: {},
  statusBadgeCorrect: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '0.25rem 0.6rem',
    borderRadius: '6px',
    fontSize: '0.8rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
  },
  statusBadgeWrong: {
    backgroundColor: '#fee2e2',
    color: '#dc2626',
    padding: '0.25rem 0.6rem',
    borderRadius: '6px',
    fontSize: '0.8rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
  },
  statusBadgeSkipped: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-muted)',
    padding: '0.25rem 0.6rem',
    borderRadius: '6px',
    fontSize: '0.8rem',
    fontWeight: '600',
    display: 'inline-flex',
    alignItems: 'center',
  },
  qStem: {
    fontSize: '1rem',
    lineHeight: '1.6',
    color: 'var(--text-main)',
    marginBottom: '1.25rem',
  },
  optionsGrid: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.6rem',
    marginBottom: '1.25rem',
  },
  optionNeutral: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  optionCorrect: {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
    border: '2px solid #22c55e',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  optionWrong: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    border: '2px solid #ef4444',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  optionPrefix: {
    width: '24px',
    height: '24px',
    borderRadius: '50%',
    backgroundColor: 'var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: '700',
    fontSize: '0.85rem',
    color: 'var(--text-main)',
    flexShrink: 0,
  },
  optionContent: {
    flex: 1,
    fontSize: '0.925rem',
    color: 'var(--text-main)',
  },
  userChoiceBadgeGreen: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '0.15rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
  },
  userChoiceBadgeRed: {
    backgroundColor: '#fee2e2',
    color: '#dc2626',
    padding: '0.15rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
  },
  correctKeyBadge: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '0.15rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
  },
  solutionBox: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '1rem 1.25rem',
    marginTop: '1rem',
  },
  solutionHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '0.5rem',
  },
  solutionTitle: {
    margin: 0,
    fontSize: '0.95rem',
    fontWeight: '700',
    color: 'var(--warning-text)',
  },
  solutionContent: {
    fontSize: '0.9rem',
    lineHeight: '1.6',
    color: 'var(--text-main)',
  },
  noSolutionBox: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.75rem 1rem',
    fontSize: '0.85rem',
    color: 'var(--text-muted)',
    marginTop: '0.75rem',
  },
  qMetaFooter: {
    display: 'flex',
    gap: '1.5rem',
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
    marginTop: '1rem',
    paddingTop: '0.75rem',
    borderTop: '1px solid var(--border-color)',
  },
  emptyQuestions: {
    textAlign: 'center',
    padding: '3rem',
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
  },
  paginationBar: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    padding: '0.75rem 1rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pageNav: {
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.4rem 0.85rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: 'var(--text-main)',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  pageNavDisabled: {
    backgroundColor: '#f0eee6',
    border: '1px solid #e8e6dc',
    borderRadius: '6px',
    padding: '0.4rem 0.85rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#a6a399',
    cursor: 'not-allowed',
    display: 'inline-flex',
    alignItems: 'center',
  },
  pageInfo: {
    fontSize: '0.9rem',
    color: '#5c5a52',
  },
};
