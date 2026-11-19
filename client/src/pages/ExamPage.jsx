import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import QuestionPalette from '../components/QuestionPalette';
import SubmitConfirmModal from '../components/SubmitConfirmModal';

export default function ExamPage({ attemptId, initialLang = 'en', onSubmitted, onExit }) {
  const { user } = useAuth();

  // Test & Attempt State
  const [testData, setTestData] = useState(null); // { title, sections }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Active question state
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(1);
  const [responses, setResponses] = useState({}); // { [qIdx]: { chosenOption, status, timeSpent, visitCount } }
  const [selectedLanguage, setSelectedLanguage] = useState(initialLang);

  // Timer State (Server-authoritative)
  const [secondsRemaining, setSecondsRemaining] = useState(null);
  const [timerAlert, setTimerAlert] = useState(false);

  // Autosave & Network State
  const [saveStatus, setSaveStatus] = useState('saved'); // 'saved' | 'saving' | 'offline'
  const queueKey = `mock_exam_queue_${user?.id || 'anon'}_${attemptId}`;
  const pendingUpdatesRef = useRef(new Map()); // Map<qIdx, { questionIndex, chosenOption, status, timeSpentDelta, visitCountDelta, answerChanged, seq }>
  const seqCounterRef = useRef(0);
  const lastTickTimeRef = useRef(Date.now());
  const activeQuestionTimerRef = useRef(null);

  // Persist queue to localStorage (never store correct answers)
  const persistQueue = useCallback(() => {
    try {
      if (pendingUpdatesRef.current.size === 0) {
        localStorage.removeItem(queueKey);
      } else {
        const safeItems = Array.from(pendingUpdatesRef.current.values()).map((u) => ({
          questionIndex: u.questionIndex,
          chosenOption: u.chosenOption,
          status: u.status,
          timeSpentDelta: u.timeSpentDelta || 0,
          visitCountDelta: u.visitCountDelta || 0,
          answerChanged: !!u.answerChanged,
          seq: u.seq || 0,
        }));
        localStorage.setItem(queueKey, JSON.stringify(safeItems));
      }
    } catch (e) {
      console.warn('Failed to persist autosave queue to localStorage:', e);
    }
  }, [queueKey]);

  // Unified helper to queue or merge an update
  const queueUpdate = useCallback((qIdx, patch) => {
    const existing = pendingUpdatesRef.current.get(qIdx) || {
      questionIndex: qIdx,
      chosenOption: null,
      status: 'not_visited',
      timeSpentDelta: 0,
      visitCountDelta: 0,
      answerChanged: false,
    };

    const merged = {
      ...existing,
      ...patch,
      questionIndex: qIdx,
      timeSpentDelta: (existing.timeSpentDelta || 0) + (patch.timeSpentDelta || 0),
      visitCountDelta: (existing.visitCountDelta || 0) + (patch.visitCountDelta || 0),
      answerChanged: existing.answerChanged || !!patch.answerChanged,
      seq: ++seqCounterRef.current,
    };

    if ('chosenOption' in patch) merged.chosenOption = patch.chosenOption;
    if ('status' in patch) merged.status = patch.status;

    pendingUpdatesRef.current.set(qIdx, merged);
    persistQueue();
  }, [persistQueue]);

  // Modals & UI
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isPaletteOpenMobile, setIsPaletteOpenMobile] = useState(false);

  // 1. Initial Load: Fetch attempt metadata and questions
  useEffect(() => {
    let isMounted = true;

    async function loadExam() {
      setLoading(true);
      try {
        // A. Load attempt details & existing responses
        const attemptRes = await fetch(`/api/attempts/${attemptId}`);
        if (!attemptRes.ok) throw new Error('Failed to load exam attempt');
        const attemptJson = await attemptRes.json();
        const att = attemptJson.attempt;

        if (att.status === 'submitted' || att.status === 'auto_submitted') {
          if (onSubmitted) onSubmitted(att);
          return;
        }

        // B. Load questions payload (strictly answer-stripped)
        const qRes = await fetch(`/api/attempts/${attemptId}/questions`);
        if (!qRes.ok) throw new Error('Failed to load questions');
        const qJson = await qRes.json();

        if (!isMounted) return;

        setTestData(qJson);
        setSecondsRemaining(att.secondsRemaining);
        setCurrentQuestionIdx(att.currentQuestionIdx || 1);

        // Language resolution: if test is not bilingual or has specific defaultLanguage
        if (qJson.defaultLanguage && (!qJson.isBilingual || !initialLang)) {
          setSelectedLanguage(qJson.defaultLanguage);
        } else if (initialLang) {
          setSelectedLanguage(initialLang);
        }

        // Populate initial responses
        const initialResponses = { ...att.responses };
        // Mark first question as not_answered if it was not_visited
        const firstQIdx = att.currentQuestionIdx || 1;
        if (!initialResponses[firstQIdx] || initialResponses[firstQIdx].status === 'not_visited') {
          const prevStatus = initialResponses[firstQIdx]?.status;
          const prevChosen = initialResponses[firstQIdx]?.chosenOption ?? null;
          const resolvedStatus = (prevStatus && prevStatus !== 'not_visited')
            ? prevStatus
            : (prevChosen !== null ? 'answered' : 'not_answered');

          initialResponses[firstQIdx] = {
            chosenOption: prevChosen,
            status: resolvedStatus,
            timeSpent: initialResponses[firstQIdx]?.timeSpent || 0,
            visitCount: (initialResponses[firstQIdx]?.visitCount || 0) + 1,
          };
          queueUpdate(firstQIdx, {
            chosenOption: initialResponses[firstQIdx].chosenOption,
            status: resolvedStatus,
            timeSpentDelta: 0,
            visitCountDelta: 1,
          });
        }

        setResponses(initialResponses);

        // Find which section contains the active question
        if (qJson.sections) {
          const secIdx = qJson.sections.findIndex((s) => s.questions.some((q) => q.index === firstQIdx));
          if (secIdx >= 0) setActiveSectionIdx(secIdx);
        }

        // Try request fullscreen (non-blocking)
        try {
          if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
          }
        } catch {}
      } catch (err) {
        if (isMounted) setError(err.message || 'Error loading examination');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadExam();

    // Prevent accidental page navigation
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = 'You have an active examination in progress. Are you sure you want to leave?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      isMounted = false;
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [attemptId]);

  // 2. Countdown Timer
  useEffect(() => {
    if (secondsRemaining === null || secondsRemaining === undefined) return;

    if (secondsRemaining <= 0) {
      // Auto-submit immediately when timer expires
      handleFinalSubmit();
      return;
    }

    if (secondsRemaining <= 300) {
      setTimerAlert(true); // Red warning under 5 minutes
    }

    const interval = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          handleFinalSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [secondsRemaining]);

  // 3. Question Time Tracker (Tracks time spent on current question)
  useEffect(() => {
    lastTickTimeRef.current = Date.now();
    activeQuestionTimerRef.current = setInterval(() => {
      const now = Date.now();
      const elapsedSeconds = (now - lastTickTimeRef.current) / 1000;
      lastTickTimeRef.current = now;

      const qIdx = currentQuestionIdx;
      queueUpdate(qIdx, {
        timeSpentDelta: elapsedSeconds,
      });
    }, 1000);

    return () => {
      if (activeQuestionTimerRef.current) clearInterval(activeQuestionTimerRef.current);
    };
  }, [currentQuestionIdx, queueUpdate]);

  // 4. Autosave Flush Function (Every 5s or on explicit action)
  const flushAutosave = useCallback(async () => {
    if (pendingUpdatesRef.current.size === 0) return;

    const updates = Array.from(pendingUpdatesRef.current.values());
    setSaveStatus('saving');

    try {
      const res = await fetch(`/api/attempts/${attemptId}/responses`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          responses: updates,
          currentQuestionIdx,
        }),
      });

      if (res.status === 410) {
        // Time expired and auto-submitted
        localStorage.removeItem(queueKey);
        alert('Time is up. Your examination has been automatically submitted.');
        if (onSubmitted) onSubmitted({ id: attemptId });
        return;
      }

      if (!res.ok) throw new Error('Autosave failed');

      const data = await res.json();
      if (data.secondsRemaining !== null && data.secondsRemaining !== undefined) {
        // Re-sync local timer to authoritative server clock
        setSecondsRemaining(data.secondsRemaining);
      }

      // Deduplicate: remove items whose seq was successfully applied
      const sentSeqMap = new Map(updates.map((u) => [u.questionIndex, u.seq]));
      for (const [qIdx, seq] of sentSeqMap.entries()) {
        const cur = pendingUpdatesRef.current.get(qIdx);
        if (cur && cur.seq <= seq) {
          pendingUpdatesRef.current.delete(qIdx);
        }
      }
      persistQueue();
      setSaveStatus('saved');
    } catch (err) {
      console.warn('Autosave offline / failed, queue retained in localStorage:', err);
      persistQueue();
      setSaveStatus('offline');
    }
  }, [attemptId, currentQuestionIdx, onSubmitted, queueKey, persistQueue]);

  // Restore queued updates on mount (page load) and flush immediately
  useEffect(() => {
    try {
      const raw = localStorage.getItem(queueKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          for (const item of parsed) {
            if (item && item.questionIndex) {
              pendingUpdatesRef.current.set(item.questionIndex, item);
              if (item.seq && item.seq > seqCounterRef.current) {
                seqCounterRef.current = item.seq;
              }
            }
          }
          flushAutosave();
        }
      }
    } catch (e) {
      console.warn('Failed to restore autosave queue on page load:', e);
    }
  }, [queueKey, flushAutosave]);

  // Flush autosave queue when network reconnects
  useEffect(() => {
    const handleOnline = () => {
      console.log('Network online re-established, flushing autosave queue...');
      flushAutosave();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [flushAutosave]);

  // Periodic 5-second autosave interval
  useEffect(() => {
    const interval = setInterval(() => {
      flushAutosave();
    }, 5000);
    return () => clearInterval(interval);
  }, [flushAutosave]);

  // Flush before unmounting
  useEffect(() => {
    return () => {
      flushAutosave();
    };
  }, [flushAutosave]);

  // Typeset MathJax when question or language changes
  useEffect(() => {
    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise().catch(() => {});
    }
  }, [currentQuestionIdx, selectedLanguage, testData]);

  // Helper to find question object by index
  const allQuestions = testData?.sections?.flatMap((s) => s.questions) || [];
  const currentQuestion = allQuestions.find((q) => q.index === currentQuestionIdx) || allQuestions[0];
  const currentResponse = responses[currentQuestionIdx] || { chosenOption: null, status: 'not_answered' };

  // 5. Question Navigation & Answer Handlers
  const navigateToQuestion = (targetIdx) => {
    if (targetIdx === currentQuestionIdx) return;
    flushAutosave();

    // If next question was not visited, mark as not_answered
    setResponses((prev) => {
      const updated = { ...prev };
      if (!updated[targetIdx] || updated[targetIdx].status === 'not_visited') {
        updated[targetIdx] = {
          chosenOption: null,
          status: 'not_answered',
          timeSpent: 0,
          visitCount: 1,
        };
        queueUpdate(targetIdx, {
          chosenOption: null,
          status: 'not_answered',
          timeSpentDelta: 0,
          visitCountDelta: 1,
        });
      }
      return updated;
    });

    // Check which section targetIdx belongs to
    if (testData?.sections) {
      const secIdx = testData.sections.findIndex((s) => s.questions.some((q) => q.index === targetIdx));
      if (secIdx >= 0) setActiveSectionIdx(secIdx);
    }

    setCurrentQuestionIdx(targetIdx);
  };

  const handleSelectOption = (optionId) => {
    if (optionId === null || optionId === undefined) return;
    const qIdx = currentQuestionIdx;
    const newChosen = Number(optionId);

    setResponses((prev) => {
      const cur = prev[qIdx] || { status: 'not_answered', timeSpent: 0, visitCount: 1 };
      const newStatus = cur.status === 'marked' ? 'answered_marked' : 'answered';

      const updated = {
        ...prev,
        [qIdx]: {
          ...cur,
          chosenOption: newChosen,
          status: newStatus,
        },
      };

      queueUpdate(qIdx, {
        chosenOption: newChosen,
        status: newStatus,
        answerChanged: true,
      });

      return updated;
    });
  };

  const handleClearResponse = () => {
    const qIdx = currentQuestionIdx;
    setResponses((prev) => {
      const cur = prev[qIdx] || { timeSpent: 0, visitCount: 1 };
      const updated = {
        ...prev,
        [qIdx]: {
          ...cur,
          chosenOption: null,
          status: 'not_answered',
        },
      };

      queueUpdate(qIdx, {
        chosenOption: null,
        status: 'not_answered',
        answerChanged: true,
      });

      return updated;
    });
  };

  const handleSaveAndNext = () => {
    const qIdx = currentQuestionIdx;
    const chosen = currentResponse.chosenOption;
    const newStatus = chosen !== null ? 'answered' : 'not_answered';

    setResponses((prev) => ({
      ...prev,
      [qIdx]: {
        ...prev[qIdx],
        status: newStatus,
      },
    }));

    queueUpdate(qIdx, {
      chosenOption: chosen,
      status: newStatus,
    });

    const nextQ = allQuestions.find((q) => q.index > qIdx);
    if (nextQ) {
      navigateToQuestion(nextQ.index);
    } else {
      flushAutosave();
    }
  };

  const handleMarkForReviewAndNext = () => {
    const qIdx = currentQuestionIdx;
    const chosen = currentResponse.chosenOption;
    const newStatus = chosen !== null ? 'answered_marked' : 'marked';

    setResponses((prev) => ({
      ...prev,
      [qIdx]: {
        ...prev[qIdx],
        status: newStatus,
      },
    }));

    queueUpdate(qIdx, {
      chosenOption: chosen,
      status: newStatus,
    });

    const nextQ = allQuestions.find((q) => q.index > qIdx);
    if (nextQ) {
      navigateToQuestion(nextQ.index);
    } else {
      flushAutosave();
    }
  };

  const handleFinalSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    await flushAutosave();

    try {
      const res = await fetch(`/api/attempts/${attemptId}/submit`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit test');

      // Clear localStorage queue on successful submit
      try {
        localStorage.removeItem(queueKey);
        pendingUpdatesRef.current.clear();
      } catch (e) {}

      if (onSubmitted) {
        onSubmitted(data);
      } else {
        alert('Examination submitted successfully!');
        if (onExit) onExit();
      }
    } catch (err) {
      alert(`Submission error: ${err.message}`);
    } finally {
      setSubmitting(false);
      setShowSubmitModal(false);
    }
  };

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Don't trigger if inside an input or modal
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || showSubmitModal) return;

      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        const optNum = parseInt(e.key, 10);
        if (currentQuestion && currentQuestion.options && currentQuestion.options[optNum - 1]) {
          handleSelectOption(currentQuestion.options[optNum - 1].id);
        }
      } else if (e.key === 'n' || e.key === 'N') {
        handleSaveAndNext();
      } else if (e.key === 'm' || e.key === 'M') {
        handleMarkForReviewAndNext();
      } else if (e.key === 'c' || e.key === 'C') {
        handleClearResponse();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentQuestion, currentResponse, showSubmitModal]);

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '36px', color: '#1d4ed8' }}></i>
        <h3 style={{ marginTop: '1rem', color: '#1e293b' }}>Loading SSC Examination Environment...</h3>
        <p style={{ color: '#64748b' }}>Syncing question palette and server timer.</p>
      </div>
    );
  }

  if (error || !testData || !currentQuestion) {
    return (
      <div style={styles.errorContainer}>
        <i className="fa-solid fa-circle-exclamation" style={{ fontSize: '40px', color: '#dc2626' }}></i>
        <h3>Unable to load examination</h3>
        <p style={{ color: '#64748b' }}>{error || 'Question set could not be initialized.'}</p>
        <button onClick={onExit} style={styles.exitBtn}>Return to Library</button>
      </div>
    );
  }

  // Format countdown string
  const formatTimer = (secs) => {
    if (secs === null || secs === undefined) return '--:--:--';
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const questionText = (() => {
    if (!currentQuestion) return '';
    if (selectedLanguage === 'hi') {
      return (currentQuestion.questionHi && currentQuestion.questionHi.trim())
        ? currentQuestion.questionHi
        : (currentQuestion.questionEn || '');
    }
    return (currentQuestion.questionEn && currentQuestion.questionEn.trim())
      ? currentQuestion.questionEn
      : (currentQuestion.questionHi || '');
  })();

  return (
    <div style={styles.examWrapper}>
      {/* 1. Header Bar: Title, Candidate Info, Timer, Language Toggle */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <div style={styles.examBadge}>SSC CBT</div>
          <h1 style={styles.headerTitle} title={testData.title}>
            {testData.title}
          </h1>
        </div>

        <div style={styles.headerRight}>
          {/* Autosave Status Pill */}
          <div style={styles.saveStatusPill}>
            {saveStatus === 'saving' && (
              <span style={{ color: '#2563eb' }}><i className="fa-solid fa-spinner fa-spin"></i> Saving...</span>
            )}
            {saveStatus === 'saved' && (
              <span style={{ color: '#16a34a' }}><i className="fa-solid fa-cloud-arrow-up"></i> Saved</span>
            )}
            {saveStatus === 'offline' && (
              <span style={{ color: '#d97706' }}><i className="fa-solid fa-cloud-slash"></i> Offline (Queued)</span>
            )}
          </div>

          {/* Language Switcher: Only toggle if test is bilingual */}
          {testData.isBilingual ? (
            <div style={styles.langToggle}>
              <span style={{ fontSize: '0.8rem', color: '#64748b', marginRight: '4px' }}>Lang:</span>
              <button
                type="button"
                onClick={() => setSelectedLanguage('en')}
                style={{ ...styles.langBtn, ...(selectedLanguage === 'en' ? styles.langBtnActive : {}) }}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setSelectedLanguage('hi')}
                style={{ ...styles.langBtn, ...(selectedLanguage === 'hi' ? styles.langBtnActive : {}) }}
              >
                HI
              </button>
            </div>
          ) : (
            <div style={styles.singleLangBadge}>
              <i className="fa-solid fa-language" style={{ marginRight: '5px', color: '#2563eb' }}></i>
              <span>{testData.defaultLanguage === 'hi' ? 'Hindi' : 'English'}</span>
            </div>
          )}

          {/* Countdown Timer */}
          <div style={{ ...styles.timerBox, backgroundColor: timerAlert ? '#fef2f2' : '#f8fafc', borderColor: timerAlert ? '#f87171' : '#cbd5e1' }}>
            <i className="fa-regular fa-clock" style={{ color: timerAlert ? '#dc2626' : '#2563eb', fontSize: '16px' }}></i>
            <span style={{ ...styles.timerDigits, color: timerAlert ? '#dc2626' : '#0f172a' }}>
              {formatTimer(secondsRemaining)}
            </span>
          </div>

          {/* Mobile Palette Toggle Button */}
          <button
            className="mobile-palette-toggle"
            onClick={() => setIsPaletteOpenMobile(!isPaletteOpenMobile)}
            style={styles.mobilePaletteBtn}
            title="Toggle Question Palette"
          >
            <i className="fa-solid fa-table-cells-large"></i>
          </button>
        </div>
      </header>

      {/* 2. Section Navigation Tabs */}
      <div style={styles.sectionTabsBar}>
        <span style={styles.sectionsLabel}>SECTIONS:</span>
        <div style={styles.tabsScroll}>
          {testData.sections.map((sec, idx) => {
            const isActive = idx === activeSectionIdx;
            return (
              <button
                key={sec.name}
                onClick={() => {
                  setActiveSectionIdx(idx);
                  if (sec.questions && sec.questions.length > 0) {
                    navigateToQuestion(sec.questions[0].index);
                  }
                }}
                style={{ ...styles.sectionTab, ...(isActive ? styles.sectionTabActive : {}) }}
              >
                {sec.name} ({sec.questions.length})
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Main Stage: Question Area + Question Palette */}
      <div style={styles.stage}>
        {/* Left: Question Viewer & Actions */}
        <main style={styles.questionPanel}>
          {/* Question Meta Bar */}
          <div style={styles.qMetaBar}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={styles.qNumBadge}>Question {currentQuestion.index}</span>
              <span style={styles.qTypeBadge}>Single Choice</span>
            </div>
            <div style={styles.marksBadge}>
              <span style={{ color: '#16a34a' }}>+{currentQuestion.marks}</span> / <span style={{ color: '#dc2626' }}>-{currentQuestion.negativeMarks}</span> Marks
            </div>
          </div>

          {/* Question Stem */}
          <div style={styles.qBody}>
            <div
              className="cbt-question-content"
              style={styles.stemText}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(questionText) }}
            />

            {/* Options List */}
            <div style={styles.optionsContainer}>
              {currentQuestion.options.map((opt, oIdx) => {
                const optText = (selectedLanguage === 'hi')
                  ? (opt.textHi || opt.text_hi || opt.textEn || opt.text_en || '')
                  : (opt.textEn || opt.text_en || opt.textHi || opt.text_hi || '');

                const isSelected = currentResponse.chosenOption !== null &&
                  currentResponse.chosenOption !== undefined &&
                  Number(currentResponse.chosenOption) === Number(opt.id);

                return (
                  <label
                    key={opt.id}
                    htmlFor={`q_${currentQuestion.index}_opt_${opt.id}`}
                    onClick={(e) => {
                      if (e.target.tagName !== 'INPUT') {
                        handleSelectOption(opt.id);
                      }
                    }}
                    style={{ ...styles.optionItem, ...(isSelected ? styles.optionItemSelected : {}) }}
                  >
                    <input
                      type="radio"
                      id={`q_${currentQuestion.index}_opt_${opt.id}`}
                      name={`question_${currentQuestion.index}`}
                      value={opt.id}
                      checked={isSelected}
                      onChange={() => handleSelectOption(opt.id)}
                      style={{ marginTop: '3px', cursor: 'pointer' }}
                    />
                    <span style={{
                      ...styles.optionLetter,
                      fontWeight: isSelected ? '700' : '600',
                      color: isSelected ? '#1d4ed8' : '#64748b',
                    }}>
                      ({String.fromCharCode(65 + oIdx)})
                    </span>
                    <div
                      className="cbt-option-content"
                      style={styles.optionText}
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(optText) }}
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Bottom Action Controls */}
          <footer style={styles.actionFooter}>
            <div style={styles.footerLeft}>
              <button
                onClick={handleMarkForReviewAndNext}
                style={styles.btnPurple}
                title="Shortcut: M"
              >
                <i className="fa-solid fa-bookmark" style={{ marginRight: '6px' }}></i>
                Mark for Review & Next
              </button>
              <button
                onClick={handleClearResponse}
                style={styles.btnSecondary}
                disabled={currentResponse.chosenOption === null}
                title="Shortcut: C"
              >
                <i className="fa-solid fa-eraser" style={{ marginRight: '6px' }}></i>
                Clear Response
              </button>
            </div>

            <div style={styles.footerRight}>
              {/* Previous Button */}
              {allQuestions.findIndex((q) => q.index === currentQuestionIdx) > 0 && (
                <button
                  onClick={() => {
                    const prevQ = allQuestions[allQuestions.findIndex((q) => q.index === currentQuestionIdx) - 1];
                    if (prevQ) navigateToQuestion(prevQ.index);
                  }}
                  style={styles.btnSecondary}
                >
                  <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i>
                  Previous
                </button>
              )}

              {/* Save & Next Button */}
              <button
                onClick={handleSaveAndNext}
                style={styles.btnPrimary}
                title="Shortcut: N"
              >
                Save & Next
                <i className="fa-solid fa-arrow-right" style={{ marginLeft: '6px' }}></i>
              </button>

              {/* Submit Test Button */}
              <button
                onClick={() => setShowSubmitModal(true)}
                style={styles.btnGreen}
              >
                <i className="fa-solid fa-check-double" style={{ marginRight: '6px' }}></i>
                Submit Test
              </button>
            </div>
          </footer>
        </main>

        {/* Right: Question Palette */}
        <QuestionPalette
          sections={testData.sections}
          activeSectionIdx={activeSectionIdx}
          currentQuestionIdx={currentQuestionIdx}
          responses={responses}
          onSelectQuestion={navigateToQuestion}
          userName={user?.displayName}
          isOpenMobile={isPaletteOpenMobile}
          onCloseMobile={() => setIsPaletteOpenMobile(false)}
        />
      </div>

      {/* Confirmation Modal */}
      {showSubmitModal && (
        <SubmitConfirmModal
          sections={testData.sections}
          responses={responses}
          onConfirm={handleFinalSubmit}
          onCancel={() => setShowSubmitModal(false)}
          submitting={submitting}
        />
      )}
    </div>
  );
}

const styles = {
  examWrapper: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#f8fafc',
    overflow: 'hidden',
  },
  loadingContainer: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
  },
  errorContainer: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
  },
  exitBtn: {
    marginTop: '1rem',
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    padding: '0.65rem 1.25rem',
    borderRadius: '6px',
    cursor: 'pointer',
    fontWeight: '600',
  },
  header: {
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #e2e8f0',
    padding: '0.6rem 1.25rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexShrink: 0,
  },
  headerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    maxWidth: '55%',
  },
  examBadge: {
    backgroundColor: '#1e40af',
    color: '#ffffff',
    fontSize: '0.75rem',
    fontWeight: '800',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    letterSpacing: '0.05em',
  },
  headerTitle: {
    fontSize: '1rem',
    fontWeight: '700',
    color: '#0f172a',
    margin: 0,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  saveStatusPill: {
    fontSize: '0.8rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
  },
  langToggle: {
    display: 'flex',
    alignItems: 'center',
    border: '1px solid #cbd5e1',
    borderRadius: '4px',
    overflow: 'hidden',
    padding: '1px',
    backgroundColor: '#f8fafc',
  },
  langBtn: {
    background: 'none',
    border: 'none',
    padding: '0.2rem 0.45rem',
    fontSize: '0.75rem',
    fontWeight: '600',
    color: '#64748b',
    cursor: 'pointer',
  },
  langBtnActive: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    borderRadius: '2px',
  },
  singleLangBadge: {
    display: 'flex',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    padding: '0.2rem 0.55rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
    border: '1px solid #bfdbfe',
  },
  timerBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.35rem 0.75rem',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
  },
  timerDigits: {
    fontFamily: 'monospace',
    fontSize: '1.1rem',
    fontWeight: '700',
    letterSpacing: '0.05em',
  },
  mobilePaletteBtn: {
    display: 'none',
    backgroundColor: '#f1f5f9',
    border: '1px solid #cbd5e1',
    borderRadius: '4px',
    padding: '0.4rem 0.6rem',
    fontSize: '1rem',
    cursor: 'pointer',
    color: '#334155',
  },
  sectionTabsBar: {
    backgroundColor: '#e2e8f0',
    padding: '0.35rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    borderBottom: '1px solid #cbd5e1',
    flexShrink: 0,
  },
  sectionsLabel: {
    fontSize: '0.75rem',
    fontWeight: '700',
    color: '#475569',
    letterSpacing: '0.05em',
  },
  tabsScroll: {
    display: 'flex',
    gap: '0.35rem',
    overflowX: 'auto',
  },
  sectionTab: {
    backgroundColor: '#ffffff',
    border: '1px solid #cbd5e1',
    borderRadius: '4px',
    padding: '0.25rem 0.65rem',
    fontSize: '0.8rem',
    fontWeight: '600',
    color: '#475569',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  sectionTabActive: {
    backgroundColor: '#1d4ed8',
    color: '#ffffff',
    borderColor: '#1d4ed8',
  },
  stage: {
    flex: 1,
    display: 'flex',
    overflow: 'hidden',
  },
  questionPanel: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#ffffff',
    overflow: 'hidden',
  },
  qMetaBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.6rem 1.5rem',
    backgroundColor: '#f8fafc',
    borderBottom: '1px solid #e2e8f0',
    flexShrink: 0,
  },
  qNumBadge: {
    fontSize: '0.95rem',
    fontWeight: '700',
    color: '#0f172a',
  },
  qTypeBadge: {
    fontSize: '0.75rem',
    color: '#64748b',
    backgroundColor: '#e2e8f0',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
  },
  marksBadge: {
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#334155',
  },
  qBody: {
    flex: 1,
    padding: '1.5rem',
    overflowY: 'auto',
  },
  stemText: {
    fontSize: '1rem',
    lineHeight: 1.6,
    color: '#1e293b',
    marginBottom: '1.5rem',
  },
  optionsContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  optionItem: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.75rem',
    padding: '0.85rem 1rem',
    borderRadius: '8px',
    border: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  optionItemSelected: {
    backgroundColor: '#eff6ff',
    borderColor: '#3b82f6',
    boxShadow: '0 0 0 1px #3b82f6',
  },
  optionLetter: {
    fontWeight: '700',
    fontSize: '0.9rem',
    color: '#334155',
    flexShrink: 0,
  },
  optionText: {
    fontSize: '0.95rem',
    lineHeight: 1.5,
    color: '#1e293b',
    flex: 1,
  },
  actionFooter: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.85rem 1.25rem',
    backgroundColor: '#f1f5f9',
    borderTop: '1px solid #cbd5e1',
    flexWrap: 'wrap',
    gap: '0.75rem',
    flexShrink: 0,
  },
  footerLeft: {
    display: 'flex',
    gap: '0.5rem',
  },
  footerRight: {
    display: 'flex',
    gap: '0.5rem',
  },
  btnPrimary: {
    backgroundColor: '#1d4ed8',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.55rem 1.15rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  btnSecondary: {
    backgroundColor: '#ffffff',
    color: '#334155',
    border: '1px solid #cbd5e1',
    borderRadius: '6px',
    padding: '0.55rem 1rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  btnPurple: {
    backgroundColor: '#7c3aed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.55rem 1.1rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  btnGreen: {
    backgroundColor: '#16a34a',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.55rem 1.25rem',
    fontSize: '0.875rem',
    fontWeight: '700',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
};
