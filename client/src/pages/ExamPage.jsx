import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import QuestionPalette from '../components/QuestionPalette';
import SubmitConfirmModal from '../components/SubmitConfirmModal';

export default function ExamPage({ attemptId, initialLang = 'en', onSubmitted, onExit }) {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  // Test & Attempt State
  const [testData, setTestData] = useState(null); // { title, timingMode, currentSectionIdx, sectionSecondsRemaining, totalSecondsRemaining, sections }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Sectional Timing State
  const [timingMode, setTimingMode] = useState('overall'); // 'overall' | 'sectional'
  const [currentSectionIdx, setCurrentSectionIdx] = useState(0);
  const [sectionSecondsRemaining, setSectionSecondsRemaining] = useState(null);
  const [sectionSwitchNotice, setSectionSwitchNotice] = useState(null);
  const [showSectionSubmitModal, setShowSectionSubmitModal] = useState(false);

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
  const responsesRef = useRef({});
  const currentQuestionIdxRef = useRef(1);
  const currentSectionIdxRef = useRef(0);
  const expiryHandlingRef = useRef(false);
  const noticeTimeoutRef = useRef(null);

  useEffect(() => { responsesRef.current = responses; }, [responses]);
  useEffect(() => { currentQuestionIdxRef.current = currentQuestionIdx; }, [currentQuestionIdx]);
  useEffect(() => { currentSectionIdxRef.current = currentSectionIdx; }, [currentSectionIdx]);

  const announceSectionStart = useCallback((secIdx, secName) => {
    const label = secName ? `Section ${secIdx + 1} started: ${secName}` : `Section ${secIdx + 1} started`;
    setSectionSwitchNotice(label);
    try {
      sessionStorage.setItem(`exam_last_sec_${attemptId}`, String(secIdx));
    } catch {}
    if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
    noticeTimeoutRef.current = setTimeout(() => setSectionSwitchNotice(null), 6000);
  }, [attemptId]);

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
        const resolvedTimingMode = qJson.timingMode || att.timingMode || 'overall';
        setTimingMode(resolvedTimingMode);

        const curSecIdx = qJson.currentSectionIdx || 0;
        setCurrentSectionIdx(curSecIdx);
        setActiveSectionIdx(curSecIdx);
        currentSectionIdxRef.current = curSecIdx;

        setSectionSecondsRemaining(qJson.sectionSecondsRemaining ?? null);
        setSecondsRemaining(qJson.totalSecondsRemaining ?? att.secondsRemaining);

        if (resolvedTimingMode === 'sectional') {
          try {
            const key = `exam_last_sec_${attemptId}`;
            const prevStored = sessionStorage.getItem(key);
            if ((prevStored !== null && Number(prevStored) < curSecIdx) || (prevStored === null && curSecIdx > 0 && att.prevSectionClosedAt)) {
              announceSectionStart(curSecIdx, qJson.sections?.[curSecIdx]?.name);
            }
            sessionStorage.setItem(key, String(curSecIdx));
          } catch {}
        }

        // Language resolution: if test is not bilingual or has specific defaultLanguage
        if (qJson.defaultLanguage && (!qJson.isBilingual || !initialLang)) {
          setSelectedLanguage(qJson.defaultLanguage);
        } else if (initialLang) {
          setSelectedLanguage(initialLang);
        }

        // Determine starting question index
        let initialQIdx = att.currentQuestionIdx || 1;
        if (resolvedTimingMode === 'sectional') {
          const activeSecQuestions = qJson.sections?.[curSecIdx]?.questions || [];
          const isInActiveSec = activeSecQuestions.some((q) => q.index === initialQIdx && !q.isLocked);
          if (!isInActiveSec && activeSecQuestions.length > 0) {
            initialQIdx = activeSecQuestions[0].index;
          }
        }
        setCurrentQuestionIdx(initialQIdx);

        // Populate initial responses
        const initialResponses = { ...att.responses };
        if (!initialResponses[initialQIdx] || initialResponses[initialQIdx].status === 'not_visited') {
          const prevStatus = initialResponses[initialQIdx]?.status;
          const prevChosen = initialResponses[initialQIdx]?.chosenOption ?? null;
          const resolvedStatus = (prevStatus && prevStatus !== 'not_visited')
            ? prevStatus
            : (prevChosen !== null ? 'answered' : 'not_answered');

          initialResponses[initialQIdx] = {
            chosenOption: prevChosen,
            status: resolvedStatus,
            timeSpent: initialResponses[initialQIdx]?.timeSpent || 0,
            visitCount: (initialResponses[initialQIdx]?.visitCount || 0) + 1,
          };
          queueUpdate(initialQIdx, {
            chosenOption: initialResponses[initialQIdx].chosenOption,
            status: resolvedStatus,
            timeSpentDelta: 0,
            visitCountDelta: 1,
          });
        }

        setResponses(initialResponses);

        // Find which section contains the active question (if overall mode)
        if (resolvedTimingMode !== 'sectional' && qJson.sections) {
          const secIdx = qJson.sections.findIndex((s) => s.questions.some((q) => q.index === initialQIdx));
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

  // 2. Countdown Timer (Overall; in sectional mode total is informational and section timer drives auto-advance)
  useEffect(() => {
    if (timingMode === 'sectional') return;
    if (secondsRemaining === null || secondsRemaining === undefined) return;

    if (secondsRemaining <= 0) {
      handleFinalSubmit();
      return;
    }

    if (secondsRemaining <= 300) {
      setTimerAlert(true);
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
  }, [timingMode, secondsRemaining]);

  // 2b. Countdown Timer (Sectional) -> saves selected option first, then syncs server auto-advance
  useEffect(() => {
    if (timingMode !== 'sectional' || sectionSecondsRemaining === null || sectionSecondsRemaining === undefined) return;

    if (sectionSecondsRemaining <= 0) {
      handleSectionExpiry();
      return;
    }

    const interval = setInterval(() => {
      setSectionSecondsRemaining((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          handleSectionExpiry();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [timingMode, sectionSecondsRemaining]);

  // 3. Question Time Tracker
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

  // 4. Autosave Flush Function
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
        localStorage.removeItem(queueKey);
        alert('Time is up. Your examination has been automatically submitted.');
        if (onSubmitted) onSubmitted({ id: attemptId });
        return;
      }

      if (!res.ok) throw new Error('Autosave failed');

      const data = await res.json();
      if (data.autoSubmitted) {
        try {
          localStorage.removeItem(queueKey);
          pendingUpdatesRef.current.clear();
        } catch {}
        if (onSubmitted) onSubmitted({ id: attemptId, status: data.status });
        return;
      }

      if (data.secondsRemaining !== null && data.secondsRemaining !== undefined) {
        setSecondsRemaining(data.secondsRemaining);
      }
      if (data.totalSecondsRemaining !== null && data.totalSecondsRemaining !== undefined) {
        setSecondsRemaining(data.totalSecondsRemaining);
      }
      if (data.timingMode === 'sectional') {
        if (data.sectionSecondsRemaining !== undefined) {
          setSectionSecondsRemaining(data.sectionSecondsRemaining);
        }
        if (data.currentSectionIdx !== undefined && data.currentSectionIdx !== currentSectionIdxRef.current) {
          const nextIdx = data.currentSectionIdx;
          setCurrentSectionIdx(nextIdx);
          setActiveSectionIdx(nextIdx);
          currentSectionIdxRef.current = nextIdx;
          const qRes = await fetch(`/api/attempts/${attemptId}/questions`);
          if (qRes.ok) {
            const qJson = await qRes.json();
            setTestData(qJson);
            const firstQ = qJson.sections?.[nextIdx]?.questions?.[0];
            if (firstQ) setCurrentQuestionIdx(firstQ.index);
            announceSectionStart(nextIdx, qJson.sections?.[nextIdx]?.name || data.sectionName);
          } else {
            announceSectionStart(nextIdx, data.sectionName);
          }
        }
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
  }, [attemptId, currentQuestionIdx, onSubmitted, queueKey, persistQueue, announceSectionStart]);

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

    // Reject navigating to locked questions
    const targetQ = allQuestions.find((q) => q.index === targetIdx);
    if (targetQ && targetQ.isLocked) return;

    flushAutosave();

    // If target question was not visited, mark as not_answered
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

    if (timingMode !== 'sectional' && testData?.sections) {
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

    const playableScope = (timingMode === 'sectional')
      ? (testData?.sections?.[activeSectionIdx]?.questions.filter((q) => !q.isLocked) || [])
      : allQuestions;

    const nextQ = playableScope.find((q) => q.index > qIdx);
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

    const playableScope = (timingMode === 'sectional')
      ? (testData?.sections?.[activeSectionIdx]?.questions.filter((q) => !q.isLocked) || [])
      : allQuestions;

    const nextQ = playableScope.find((q) => q.index > qIdx);
    if (nextQ) {
      navigateToQuestion(nextQ.index);
    } else {
      flushAutosave();
    }
  };

  /**
   * Called when section timer hits 0: flush any selected answer on the current question first,
   * then let the server's auto-advance / auto-submit state transition us cleanly.
   */
  const handleSectionExpiry = async () => {
    if (expiryHandlingRef.current) return;
    expiryHandlingRef.current = true;
    try {
      const qIdx = currentQuestionIdxRef.current;
      const curResp = responsesRef.current[qIdx];
      if (curResp && curResp.chosenOption !== null && curResp.chosenOption !== undefined) {
        const finalStatus = (curResp.status === 'marked' || curResp.status === 'answered_marked')
          ? 'answered_marked'
          : 'answered';
        setResponses((prev) => ({
          ...prev,
          [qIdx]: { ...prev[qIdx], status: finalStatus },
        }));
        queueUpdate(qIdx, {
          chosenOption: curResp.chosenOption,
          status: finalStatus,
        });
      }
      await flushAutosave();

      // Poll up to ~2.7s in case client 1s tick hit 0 slightly ahead of server section_deadline
      const prevIdx = currentSectionIdxRef.current;
      for (let attemptNum = 0; attemptNum < 6; attemptNum++) {
        const attRes = await fetch(`/api/attempts/${attemptId}`);
        if (attRes.ok) {
          const attJson = await attRes.json();
          const att = attJson.attempt;
          if (att.status === 'submitted' || att.status === 'auto_submitted') {
            try {
              localStorage.removeItem(queueKey);
              pendingUpdatesRef.current.clear();
            } catch {}
            if (onSubmitted) onSubmitted(att);
            return;
          }
          if ((att.currentSectionIdx || 0) > prevIdx) {
            const nextIdx = att.currentSectionIdx;
            const qRes = await fetch(`/api/attempts/${attemptId}/questions`);
            if (qRes.ok) {
              const qJson = await qRes.json();
              setTestData(qJson);
              setCurrentSectionIdx(nextIdx);
              setActiveSectionIdx(nextIdx);
              currentSectionIdxRef.current = nextIdx;
              setSectionSecondsRemaining(qJson.sectionSecondsRemaining ?? att.sectionSecondsRemaining);
              setSecondsRemaining(qJson.totalSecondsRemaining ?? att.totalSecondsRemaining);
              const firstQ = qJson.sections?.[nextIdx]?.questions?.[0];
              if (firstQ) {
                setCurrentQuestionIdx(firstQ.index);
                setResponses((prev) => {
                  if (prev[firstQ.index] && prev[firstQ.index].status !== 'not_visited') return prev;
                  return {
                    ...prev,
                    [firstQ.index]: { chosenOption: null, status: 'not_answered', timeSpent: 0, visitCount: 1 },
                  };
                });
              }
              setShowSectionSubmitModal(false);
              announceSectionStart(nextIdx, qJson.sections?.[nextIdx]?.name);
            }
            return;
          }
        }
        await new Promise((r) => setTimeout(r, 450));
      }
    } finally {
      expiryHandlingRef.current = false;
    }
  };

  const handleSectionSubmit = async (auto = false) => {
    if (submitting) return;
    setSubmitting(true);
    await flushAutosave();

    try {
      const res = await fetch(`/api/attempts/${attemptId}/section-submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoSubmit: auto, sectionIdx: currentSectionIdxRef.current }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit section');

      if (data.testFinished) {
        try {
          localStorage.removeItem(queueKey);
          pendingUpdatesRef.current.clear();
        } catch (e) {}

        if (onSubmitted) {
          onSubmitted(data.result || data);
        } else {
          alert('Examination completed successfully!');
          if (onExit) onExit();
        }
        return;
      }

      // Advance section (or sync if section-submit was a stale click right after expiry)
      const nextSecIdx = data.currentSectionIdx;
      setCurrentSectionIdx(nextSecIdx);
      setActiveSectionIdx(nextSecIdx);
      currentSectionIdxRef.current = nextSecIdx;
      setSectionSecondsRemaining(data.sectionSecondsRemaining);
      if (data.totalSecondsRemaining !== undefined) {
        setSecondsRemaining(data.totalSecondsRemaining);
      }

      announceSectionStart(nextSecIdx, data.sectionName);

      // Refresh questions payload
      const qRes = await fetch(`/api/attempts/${attemptId}/questions`);
      if (qRes.ok) {
        const qJson = await qRes.json();
        setTestData(qJson);
        const nextQ = qJson.sections?.[nextSecIdx]?.questions?.[0];
        if (nextQ) {
          setCurrentQuestionIdx(nextQ.index);
          setResponses((prev) => {
            if (prev[nextQ.index] && prev[nextQ.index].status !== 'not_visited') return prev;
            return {
              ...prev,
              [nextQ.index]: { chosenOption: null, status: 'not_answered', timeSpent: 0, visitCount: 1 },
            };
          });
        }
      }
    } catch (err) {
      alert(`Section submission error: ${err.message}`);
    } finally {
      setSubmitting(false);
      setShowSectionSubmitModal(false);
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
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || showSubmitModal || showSectionSubmitModal) return;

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
  }, [currentQuestion, currentResponse, showSubmitModal, showSectionSubmitModal]);

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '36px', color: 'var(--accent)' }}></i>
        <h3 style={{ marginTop: '1rem', color: 'var(--text-main)' }}>Loading SSC Examination Environment...</h3>
        <p style={{ color: 'var(--text-muted)' }}>Syncing question palette and server timer.</p>
      </div>
    );
  }

  if (error || !testData || !currentQuestion) {
    return (
      <div style={styles.errorContainer}>
        <i className="fa-solid fa-circle-exclamation" style={{ fontSize: '40px', color: 'var(--danger)' }}></i>
        <h3 style={{ color: 'var(--text-main)' }}>Unable to load examination</h3>
        <p style={{ color: 'var(--text-muted)' }}>{error || 'Question set could not be initialized.'}</p>
        <button onClick={onExit} style={styles.exitBtn}>Return to Library</button>
      </div>
    );
  }

  // Format countdown string
  const formatTimer = (secs) => {
    if (secs === null || secs === undefined) return '--:--:--';
    const clamped = Math.max(0, secs);
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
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

  const playableScope = (timingMode === 'sectional')
    ? (testData.sections[activeSectionIdx]?.questions.filter((q) => !q.isLocked) || [])
    : allQuestions;
  const currentIdxInScope = playableScope.findIndex((q) => q.index === currentQuestionIdx);
  const prevQuestion = currentIdxInScope > 0 ? playableScope[currentIdxInScope - 1] : null;
  const isLastSection = timingMode !== 'sectional' || (activeSectionIdx >= testData.sections.length - 1);
  const currentSectionName = testData.sections[activeSectionIdx]?.name || `Section ${activeSectionIdx + 1}`;
  const futureSectionsSeconds = (timingMode === 'sectional' && testData?.sections)
    ? testData.sections.slice(currentSectionIdx + 1).reduce((sum, s) => sum + (Number(s.durationSeconds) || 0), 0)
    : 0;
  const displayedTotalSeconds = (timingMode === 'sectional' && sectionSecondsRemaining !== null)
    ? sectionSecondsRemaining + futureSectionsSeconds
    : secondsRemaining;

  return (
    <div style={styles.examWrapper}>
      {/* 1. Header Bar: Title, Candidate Info, Timers, Theme Toggle, Language Toggle */}
      <header className="cbt-header" style={styles.header}>
        <div className="cbt-header-left" style={styles.headerLeft}>
          <div style={styles.examBadge}>SSC CBT</div>
          <h1 style={styles.headerTitle} title={testData.title}>
            {testData.title}
          </h1>
        </div>

        <div className="cbt-header-right" style={styles.headerRight}>
          {/* Theme Toggle Button */}
          <button
            type="button"
            onClick={toggleTheme}
            style={styles.themeToggleBtn}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            aria-label="Toggle theme"
            id="theme-toggle-btn"
          >
            <i className={theme === 'dark' ? "fa-solid fa-sun" : "fa-solid fa-moon"}></i>
          </button>

          {/* Autosave Status Pill */}
          <div style={styles.saveStatusPill}>
            {saveStatus === 'saving' && (
              <span style={{ color: 'var(--accent)' }}><i className="fa-solid fa-spinner fa-spin"></i> Saving...</span>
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
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginRight: '4px' }}>Lang:</span>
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
              <i className="fa-solid fa-language" style={{ marginRight: '5px', color: 'var(--accent)' }}></i>
              <span>{testData.defaultLanguage === 'hi' ? 'Hindi' : 'English'}</span>
            </div>
          )}

          {/* Timers */}
          {timingMode === 'sectional' ? (
            <div style={styles.sectionalTimerGroup}>
              <div style={{
                ...styles.timerBox,
                backgroundColor: (sectionSecondsRemaining <= 60) ? 'var(--danger-subtle)' : 'var(--bg-subtle)',
                borderColor: (sectionSecondsRemaining <= 60) ? 'var(--danger)' : 'var(--border-color)',
              }}>
                <i className="fa-regular fa-clock" style={{ color: (sectionSecondsRemaining <= 60) ? 'var(--danger)' : 'var(--accent)', fontSize: '16px' }}></i>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '0.65rem', fontWeight: '700', textTransform: 'uppercase', color: (sectionSecondsRemaining <= 60) ? 'var(--danger)' : 'var(--text-muted)' }}>
                    Section Time
                  </span>
                  <span style={{ ...styles.timerDigits, color: (sectionSecondsRemaining <= 60) ? 'var(--danger)' : 'var(--text-main)' }}>
                    {formatTimer(sectionSecondsRemaining)}
                  </span>
                </div>
              </div>
              <div style={styles.totalTimerBox}>
                <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: '600' }}>Total:</span>
                <span style={{ fontSize: '0.8rem', fontFamily: 'monospace', fontWeight: '700', color: 'var(--text-main)' }}>
                  {formatTimer(displayedTotalSeconds)}
                </span>
              </div>
            </div>
          ) : (
            <div style={{
              ...styles.timerBox,
              backgroundColor: timerAlert ? 'var(--danger-subtle)' : 'var(--bg-subtle)',
              borderColor: timerAlert ? 'var(--danger)' : 'var(--border-color)',
            }}>
              <i className="fa-regular fa-clock" style={{ color: timerAlert ? 'var(--danger)' : 'var(--accent)', fontSize: '16px' }}></i>
              <span style={{ ...styles.timerDigits, color: timerAlert ? 'var(--danger)' : 'var(--text-main)' }}>
                {formatTimer(secondsRemaining)}
              </span>
            </div>
          )}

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
      <div style={styles.sectionTabsBar} className="cbt-section-tabs-bar">
        <span style={styles.sectionsLabel}>SECTIONS:</span>
        <div style={styles.tabsScroll} className="cbt-tabs-scroll">
          {testData.sections.map((sec, idx) => {
            const isActive = idx === activeSectionIdx;
            const isCompleted = timingMode === 'sectional' && idx < currentSectionIdx;
            const isLocked = timingMode === 'sectional' && (idx !== currentSectionIdx || sec.isLocked);
            return (
              <button
                key={sec.name}
                className={`cbt-section-tab ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''} ${isLocked ? 'locked' : ''}`}
                data-section-idx={idx}
                disabled={isLocked || isCompleted}
                onClick={() => {
                  if (isLocked || isCompleted) return;
                  setActiveSectionIdx(idx);
                  if (sec.questions && sec.questions.length > 0) {
                    navigateToQuestion(sec.questions[0].index);
                  }
                }}
                style={{
                  ...styles.sectionTab,
                  ...(isActive ? styles.sectionTabActive : {}),
                  ...(isCompleted ? styles.sectionTabCompleted : {}),
                  ...(isLocked && !isCompleted ? styles.sectionTabLocked : {}),
                }}
                title={isCompleted ? "Section Completed" : isLocked ? "Section Locked" : sec.name}
              >
                {sec.name} ({sec.questionCount ?? (sec.questions ? sec.questions.length : 0)})
                {isCompleted && <i className="fa-solid fa-check" style={{ marginLeft: '4px', fontSize: '0.75rem' }}></i>}
                {isLocked && !isCompleted && <i className="fa-solid fa-lock" style={{ marginLeft: '4px', fontSize: '0.75rem' }}></i>}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2b. Section Switch & Warning Banners */}
      {sectionSwitchNotice && (
        <div id="section-switch-notice" style={styles.sectionNoticeBanner}>
          <i className="fa-solid fa-circle-info" style={{ marginRight: '8px' }}></i>
          {sectionSwitchNotice}
        </div>
      )}

      {timingMode === 'sectional' && sectionSecondsRemaining !== null && sectionSecondsRemaining <= 60 && sectionSecondsRemaining > 0 && (
        <div id="section-warning-banner" style={styles.sectionWarningBanner}>
          <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: '8px' }}></i>
          <strong>Warning:</strong> Less than 1 minute remaining in this section ({currentSectionName}). Answers will lock and advance automatically when time expires.
        </div>
      )}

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
              <span style={{ color: '#16a34a' }}>+{currentQuestion.marks}</span> / <span style={{ color: '#dc2626' }}>-{Math.abs(currentQuestion.negativeMarks || 0)}</span> Marks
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
              {currentQuestion.options && currentQuestion.options.map((opt, oIdx) => {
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
                      color: isSelected ? 'var(--accent)' : 'var(--text-muted)',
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
              {prevQuestion && (
                <button
                  onClick={() => navigateToQuestion(prevQuestion.index)}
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

              {/* Submit Section or Submit Test Button */}
              {timingMode === 'sectional' && !isLastSection ? (
                <button
                  onClick={() => setShowSectionSubmitModal(true)}
                  style={styles.btnSectionSubmit}
                  id="submit-section-btn"
                >
                  <i className="fa-solid fa-forward-step" style={{ marginRight: '6px' }}></i>
                  Submit Section
                </button>
              ) : (
                <button
                  onClick={() => setShowSubmitModal(true)}
                  style={styles.btnGreen}
                  id="submit-test-btn"
                >
                  <i className="fa-solid fa-check-double" style={{ marginRight: '6px' }}></i>
                  Submit Test
                </button>
              )}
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
          userName={user?.displayName || user?.name || 'Student'}
          isOpenMobile={isPaletteOpenMobile}
          onCloseMobile={() => setIsPaletteOpenMobile(false)}
        />
      </div>

      {/* Section Submit Confirmation Modal */}
      {showSectionSubmitModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.sectionModal}>
            <div style={styles.sectionModalHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <i className="fa-solid fa-forward-step" style={{ color: 'var(--accent)', fontSize: '20px' }}></i>
                <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--text-main)' }}>Submit Section: {currentSectionName}?</h3>
              </div>
              <button onClick={() => setShowSectionSubmitModal(false)} style={styles.closeBtn} disabled={submitting}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div style={{ padding: '1.25rem' }}>
              <p style={{ margin: '0 0 1rem 0', color: 'var(--text-main)', fontSize: '0.9rem', lineHeight: 1.5 }}>
                Are you sure you want to proceed to the next section?
              </p>
              <div style={{ backgroundColor: 'var(--warning-subtle)', border: '1px solid var(--warning)', borderRadius: '6px', padding: '0.75rem 1rem', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                <i className="fa-solid fa-triangle-exclamation" style={{ color: 'var(--warning-text)', marginTop: '2px' }}></i>
                <span style={{ fontSize: '0.85rem', color: 'var(--warning-text)', lineHeight: 1.4 }}>
                  Once you submit this section, it will be <strong>permanently locked</strong>. You will not be able to revisit or modify any answers in this section. Any unused time in this section will <strong>not</strong> carry over.
                </span>
              </div>
            </div>
            <div style={{ padding: '1rem 1.25rem', backgroundColor: 'var(--bg-subtle)', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setShowSectionSubmitModal(false)}
                style={styles.btnSecondary}
                disabled={submitting}
              >
                Resume Section
              </button>
              <button
                type="button"
                onClick={() => handleSectionSubmit(false)}
                style={styles.btnPrimary}
                disabled={submitting}
              >
                {submitting ? 'Submitting...' : 'Submit Section & Proceed'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Examination Submit Confirmation Modal */}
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
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
    overflow: 'hidden',
  },
  loadingContainer: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
  },
  errorContainer: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
  },
  exitBtn: {
    marginTop: '1rem',
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    border: 'none',
    padding: '0.65rem 1.25rem',
    borderRadius: '6px',
    cursor: 'pointer',
    fontWeight: '600',
  },
  header: {
    backgroundColor: 'var(--bg-surface)',
    borderBottom: '1px solid var(--border-color)',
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
    backgroundColor: 'var(--accent)',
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
    color: 'var(--text-main)',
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
  themeToggleBtn: {
    background: 'none',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.35rem 0.6rem',
    cursor: 'pointer',
    color: 'var(--text-main)',
    backgroundColor: 'var(--bg-subtle)',
    fontSize: '0.9rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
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
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    overflow: 'hidden',
    padding: '1px',
    backgroundColor: 'var(--bg-subtle)',
  },
  langBtn: {
    background: 'none',
    border: 'none',
    padding: '0.2rem 0.45rem',
    fontSize: '0.75rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
    cursor: 'pointer',
  },
  langBtnActive: {
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    borderRadius: '2px',
  },
  singleLangBadge: {
    display: 'flex',
    alignItems: 'center',
    backgroundColor: 'var(--accent-subtle)',
    color: 'var(--accent-text)',
    padding: '0.2rem 0.55rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
    border: '1px solid var(--accent)',
  },
  sectionalTimerGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  timerBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.35rem 0.75rem',
    borderRadius: '6px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
  },
  totalTimerBox: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    padding: '0.2rem 0.45rem',
    borderRadius: '4px',
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
  },
  timerDigits: {
    fontFamily: 'monospace',
    fontSize: '1.1rem',
    fontWeight: '700',
    letterSpacing: '0.05em',
  },
  mobilePaletteBtn: {
    display: 'none',
    backgroundColor: 'var(--bg-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    padding: '0.4rem 0.6rem',
    fontSize: '1rem',
    cursor: 'pointer',
    color: 'var(--text-main)',
  },
  sectionTabsBar: {
    backgroundColor: 'var(--bg-subtle)',
    padding: '0.35rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    borderBottom: '1px solid var(--border-color)',
    flexShrink: 0,
  },
  sectionsLabel: {
    fontSize: '0.75rem',
    fontWeight: '700',
    color: 'var(--text-muted)',
    letterSpacing: '0.05em',
  },
  tabsScroll: {
    display: 'flex',
    gap: '0.35rem',
    overflowX: 'auto',
  },
  sectionTab: {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    padding: '0.25rem 0.65rem',
    fontSize: '0.8rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    display: 'flex',
    alignItems: 'center',
  },
  sectionTabActive: {
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    borderColor: 'var(--accent)',
  },
  sectionTabCompleted: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-subtle)',
    borderColor: 'var(--border-color)',
    cursor: 'not-allowed',
    opacity: 0.7,
  },
  sectionTabLocked: {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-subtle)',
    borderColor: 'var(--border-color)',
    cursor: 'not-allowed',
    opacity: 0.6,
  },
  sectionNoticeBanner: {
    backgroundColor: 'var(--info-subtle)',
    color: 'var(--info-text)',
    padding: '0.5rem 1.25rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    borderBottom: '1px solid var(--info)',
    display: 'flex',
    alignItems: 'center',
  },
  sectionWarningBanner: {
    backgroundColor: 'var(--warning-subtle)',
    color: 'var(--warning-text)',
    padding: '0.5rem 1.25rem',
    fontSize: '0.85rem',
    borderBottom: '1px solid var(--warning)',
    display: 'flex',
    alignItems: 'center',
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
    backgroundColor: 'var(--bg-surface)',
    overflow: 'hidden',
  },
  qMetaBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.6rem 1.5rem',
    backgroundColor: 'var(--bg-subtle)',
    borderBottom: '1px solid var(--border-color)',
    flexShrink: 0,
  },
  qNumBadge: {
    fontSize: '0.95rem',
    fontWeight: '700',
    color: 'var(--text-main)',
  },
  qTypeBadge: {
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
    backgroundColor: 'var(--border-color)',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
  },
  marksBadge: {
    fontSize: '0.85rem',
    fontWeight: '600',
    color: 'var(--text-muted)',
  },
  qBody: {
    flex: 1,
    padding: '1.5rem',
    overflowY: 'auto',
  },
  stemText: {
    fontSize: '1rem',
    lineHeight: 1.6,
    color: 'var(--text-main)',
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
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  optionItemSelected: {
    backgroundColor: 'var(--accent-subtle)',
    borderColor: 'var(--accent)',
    boxShadow: '0 0 0 1px var(--accent)',
  },
  optionLetter: {
    fontWeight: '700',
    fontSize: '0.9rem',
    color: 'var(--text-muted)',
    flexShrink: 0,
  },
  optionText: {
    fontSize: '0.95rem',
    lineHeight: 1.5,
    color: 'var(--text-main)',
    flex: 1,
  },
  actionFooter: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.85rem 1.25rem',
    backgroundColor: 'var(--bg-subtle)',
    borderTop: '1px solid var(--border-color)',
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
    backgroundColor: 'var(--accent)',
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
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.55rem 1rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  btnPurple: {
    backgroundColor: 'var(--cbt-marked)',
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
    backgroundColor: 'var(--cbt-answered)',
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
  btnSectionSubmit: {
    backgroundColor: '#b45309',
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
  modalOverlay: {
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
  sectionModal: {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    width: '100%',
    maxWidth: '520px',
    boxShadow: 'var(--shadow-lg)',
    border: '1px solid var(--border-color)',
    overflow: 'hidden',
  },
  sectionModalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '1rem 1.25rem',
    borderBottom: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.15rem',
    cursor: 'pointer',
    color: 'var(--text-muted)',
  },
};
