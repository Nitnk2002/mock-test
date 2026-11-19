// Mock Test Player - Unified CBT Engine with Client-Side Gzip & Bilingual Switch
(function() {
  'use strict';

  // State Variables
  let testData = null;
  let questions = [];
  let currentIdx = 0;
  let currentLang = 'en'; // 'en' or 'hi'
  let userAnswers = {};   // { qIdx: optionIdx }
  let visited = new Set();
  let markedForReview = new Set();
  let isReviewMode = false;
  let timerInterval = null;
  let secondsRemaining = 3600;
  let totalDuration = 3600;
  let startTime = Date.now();
  let mathJaxLoaded = false;

  // DOM Elements
  const playerTitle = document.getElementById('playerTitle');
  const timerDisplay = document.getElementById('timerDisplay');
  const timerBox = document.getElementById('timerBox');
  const langToggleBtn = document.getElementById('langToggleBtn');
  const currentLangLabel = document.getElementById('currentLangLabel');
  const qNumberDisplay = document.getElementById('qNumberDisplay');
  const qMarksDisplay = document.getElementById('qMarksDisplay');
  const questionContent = document.getElementById('questionContent');
  const optionsContainer = document.getElementById('optionsContainer');
  const solutionBox = document.getElementById('solutionBox');
  const solutionContent = document.getElementById('solutionContent');
  const sectionTabs = document.getElementById('sectionTabs');
  const paletteGrid = document.getElementById('paletteGrid');
  const paletteSidebar = document.getElementById('paletteSidebar');
  const paletteToggleBtn = document.getElementById('paletteToggleBtn');

  // Action Buttons
  const prevQBtn = document.getElementById('prevQBtn');
  const nextQBtn = document.getElementById('nextQBtn');
  const markReviewBtn = document.getElementById('markReviewBtn');
  const clearResponseBtn = document.getElementById('clearResponseBtn');
  const submitTestBtn = document.getElementById('submitTestBtn');

  // Modal Elements
  const scoreModal = document.getElementById('scoreModal');
  const modalScoreVal = document.getElementById('modalScoreVal');
  const modalAccuracyVal = document.getElementById('modalAccuracyVal');
  const modalCorrectVal = document.getElementById('modalCorrectVal');
  const modalIncorrectVal = document.getElementById('modalIncorrectVal');
  const modalUnattemptedVal = document.getElementById('modalUnattemptedVal');
  const modalTimeVal = document.getElementById('modalTimeVal');
  const modalReviewBtn = document.getElementById('modalReviewBtn');
  const modalRetryMistakesBtn = document.getElementById('modalRetryMistakesBtn');

  // Theme Management
  const themeToggle = document.getElementById('playerThemeToggle');
  const savedTheme = localStorage.getItem('mock_theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', savedTheme);
  updateThemeIcon(savedTheme);

  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('mock_theme', next);
    updateThemeIcon(next);
  });

  function updateThemeIcon(t) {
    themeToggle.innerHTML = t === 'dark' ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
  }

  // Mobile Palette Toggle
  if (paletteToggleBtn) {
    paletteToggleBtn.addEventListener('click', () => {
      paletteSidebar.classList.toggle('open');
    });
  }

  // --- Decompression & Initialization ---

  async function decompressGzip(arrayBuffer) {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(arrayBuffer);
      writer.close();
      const response = new Response(ds.readable);
      return await response.json();
    } else {
      // Fallback for older browsers
      if (typeof fflate === 'undefined') {
        await new Promise((resolve) => {
          const s = document.createElement('script');
          s.src = 'https://cdnjs.cloudflare.com/ajax/libs/fflate/0.8.2/fflate.umd.min.js';
          s.onload = resolve;
          document.head.appendChild(s);
        });
      }
      const decompressed = fflate.decompressSync(new Uint8Array(arrayBuffer));
      const str = new TextDecoder().decode(decompressed);
      return JSON.parse(str);
    }
  }

  async function initPlayer() {
    const urlParams = new URLSearchParams(window.location.search);
    const filePath = urlParams.get('file');

    if (!filePath) {
      questionContent.innerHTML = '<p style="color:var(--danger)">No test file specified. <a href="index.html">Return to library</a>.</p>';
      return;
    }

    try {
      playerTitle.textContent = 'Loading test...';
      const res = await fetch(filePath);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const buffer = await res.arrayBuffer();
      testData = await decompressGzip(buffer);
      questions = testData.questions;

      playerTitle.textContent = testData.title;
      document.title = `${testData.title} | Mock Test Practice`;

      // Set initial language
      if (testData.language === 'Hindi') {
        currentLang = 'hi';
      } else {
        currentLang = 'en';
      }
      updateLangToggleUI();

      // MathJax dynamic load
      if (testData.has_mathjax) {
        loadMathJax();
      }

      // Check for saved progress or previous attempt
      loadSavedState();

      // Setup sections & palette
      renderSectionTabs();
      renderPalette();

      // Start Timer
      if (!isReviewMode) {
        totalDuration = testData.duration_seconds || 3600;
        secondsRemaining = totalDuration;
        startTimer();
      } else {
        timerDisplay.textContent = 'REVIEW';
      }

      // Render Question 0
      renderQuestion(0);

    } catch (err) {
      questionContent.innerHTML = `<p style="color:var(--danger)">Failed to load test: ${err.message}. <a href="index.html">Return to library</a>.</p>`;
      playerTitle.textContent = 'Error Loading Test';
    }
  }

  function loadMathJax() {
    if (window.MathJax) {
      mathJaxLoaded = true;
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/mathjax/3.2.2/es5/tex-mml-chtml.min.js';
    script.async = true;
    script.onload = () => {
      mathJaxLoaded = true;
      triggerMathTypeset();
    };
    document.head.appendChild(script);
  }

  function triggerMathTypeset() {
    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise([questionContent, optionsContainer, solutionBox]).catch(() => {});
    }
  }

  // --- Language Toggle Logic ---

  function updateLangToggleUI() {
    const hasEn = questions.some(q => q.question && q.question.en);
    const hasHi = questions.some(q => q.question && q.question.hi);

    if (hasEn && hasHi) {
      langToggleBtn.style.display = 'inline-flex';
      currentLangLabel.textContent = currentLang === 'en' ? 'EN | hi' : 'HI | en';
    } else if (hasHi) {
      currentLang = 'hi';
      langToggleBtn.style.display = 'none';
    } else {
      currentLang = 'en';
      langToggleBtn.style.display = 'none';
    }
  }

  langToggleBtn.addEventListener('click', () => {
    currentLang = currentLang === 'en' ? 'hi' : 'en';
    updateLangToggleUI();
    renderQuestion(currentIdx);
  });

  // --- State Persistence ---

  function loadSavedState() {
    const progKey = `mock_progress_${testData.id}`;
    const raw = localStorage.getItem(progKey);
    if (raw) {
      try {
        const saved = JSON.parse(raw);
        if (saved.status === 'completed') {
          isReviewMode = true;
          userAnswers = saved.userAnswers || {};
          submitTestBtn.textContent = 'Results Summary';
        }
      } catch (e) {}
    }
  }

  function saveProgress() {
    if (isReviewMode) return;
    const progKey = `mock_progress_${testData.id}`;
    const state = {
      status: 'in_progress',
      userAnswers: userAnswers,
      currentIdx: currentIdx,
      secondsRemaining: secondsRemaining,
      lastUpdated: new Date().toISOString()
    };
    localStorage.setItem(progKey, JSON.stringify(state));
  }

  // --- Sections & Palette ---

  function renderSectionTabs() {
    const sections = testData.sections || ['General'];
    if (sections.length <= 1) {
      sectionTabs.style.display = 'none';
      return;
    }

    sectionTabs.style.display = 'flex';
    sectionTabs.innerHTML = sections.map((sec, idx) => `
      <button class="sec-tab ${idx === 0 ? 'active' : ''}" data-section="${escapeHtml(sec)}">
        ${escapeHtml(sec)}
      </button>
    `).join('');

    sectionTabs.querySelectorAll('.sec-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const targetSec = tab.getAttribute('data-section');
        const firstQIdx = questions.findIndex(q => q.section === targetSec);
        if (firstQIdx !== -1) {
          renderQuestion(firstQIdx);
        }
      });
    });
  }

  function updateActiveSectionTab(secName) {
    sectionTabs.querySelectorAll('.sec-tab').forEach(tab => {
      tab.classList.toggle('active', tab.getAttribute('data-section') === secName);
    });
  }

  function renderPalette() {
    paletteGrid.innerHTML = questions.map((q, idx) => {
      const statusClass = getQuestionStatusClass(idx);
      return `
        <button class="palette-btn ${statusClass} ${idx === currentIdx ? 'active' : ''}" data-idx="${idx}">
          ${idx + 1}
        </button>
      `;
    }).join('');

    paletteGrid.querySelectorAll('.palette-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-idx'), 10);
        renderQuestion(idx);
        if (window.innerWidth <= 768) {
          paletteSidebar.classList.remove('open');
        }
      });
    });
  }

  function getQuestionStatusClass(idx) {
    const isAns = userAnswers[idx] !== undefined;
    const isMarked = markedForReview.has(idx);
    const isVis = visited.has(idx);

    if (isAns && isMarked) return 'q-ans-marked';
    if (isMarked) return 'q-marked';
    if (isAns) return 'q-answered';
    if (isVis) return 'q-not-answered';
    return 'q-not-visited';
  }

  function updatePaletteItem(idx) {
    const btn = paletteGrid.children[idx];
    if (btn) {
      btn.className = `palette-btn ${getQuestionStatusClass(idx)} ${idx === currentIdx ? 'active' : ''}`;
    }
  }

  // --- Question Rendering ---

  function renderQuestion(idx) {
    if (idx < 0 || idx >= questions.length) return;

    // Mark previous question visited
    visited.add(currentIdx);
    updatePaletteItem(currentIdx);

    currentIdx = idx;
    visited.add(currentIdx);

    const q = questions[currentIdx];

    // Update section tab if applicable
    updateActiveSectionTab(q.section);

    // Header info
    qNumberDisplay.textContent = `Question ${currentIdx + 1} of ${questions.length}`;
    qMarksDisplay.textContent = `Marks: +${q.marks} / ${q.negative_marks}`;

    // Question Text in selected language
    let qText = (q.question && q.question[currentLang]) ? q.question[currentLang] : (q.question.en || q.question.hi || '');
    questionContent.innerHTML = qText;

    // Options in selected language
    const currentSelection = userAnswers[currentIdx];
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

    optionsContainer.innerHTML = q.options.map((opt, optIdx) => {
      let optText = (opt && opt[currentLang]) ? opt[currentLang] : (opt.en || opt.hi || '');
      const isSelected = currentSelection === optIdx;

      let extraClass = '';
      if (isReviewMode) {
        if (q.no_key) {
          if (isSelected) {
            extraClass = 'selected';
          }
        } else {
          if (optIdx === q.correct_option_id) {
            extraClass = 'correct';
          } else if (isSelected && optIdx !== q.correct_option_id) {
            extraClass = 'incorrect';
          }
        }
      } else if (isSelected) {
        extraClass = 'selected';
      }

      return `
        <div class="option-item ${extraClass}" data-opt="${optIdx}">
          <div class="option-indicator">${letters[optIdx] || optIdx + 1}</div>
          <div class="option-text">${optText}</div>
        </div>
      `;
    }).join('');

    // Attach option click handlers
    if (!isReviewMode) {
      optionsContainer.querySelectorAll('.option-item').forEach(el => {
        el.addEventListener('click', () => {
          const optIdx = parseInt(el.getAttribute('data-opt'), 10);
          userAnswers[currentIdx] = optIdx;
          renderQuestion(currentIdx);
          saveProgress();
        });
      });
    }

    // Solution (in review mode)
    if (isReviewMode) {
      solutionBox.style.display = 'block';
      let noticeHtml = '';
      if (q.no_key) {
        noticeHtml = '<div style="background:var(--card-bg, #f3f4f6); border-left:4px solid var(--warning, #f59e0b); padding:8px 12px; margin-bottom:12px; border-radius:4px; font-weight:600; color:var(--text);"><i class="fas fa-info-circle" style="color:var(--warning, #f59e0b);"></i> Practice-Only Question (No official answer key; unscored)</div>';
      }
      solutionContent.innerHTML = noticeHtml + (q.solution || '<p>No detailed solution available.</p>');
    } else {
      solutionBox.style.display = 'none';
    }

    // Update action buttons state
    prevQBtn.disabled = currentIdx === 0;
    nextQBtn.innerHTML = currentIdx === questions.length - 1 ? 'Finish <i class="fas fa-flag-checkered"></i>' : 'Next <i class="fas fa-chevron-right"></i>';

    const isMarked = markedForReview.has(currentIdx);
    markReviewBtn.innerHTML = isMarked ? '<i class="fas fa-flag" style="color:var(--purple)"></i> Unmark Review' : '<i class="far fa-flag"></i> Mark for Review';

    updatePaletteItem(currentIdx);
    triggerMathTypeset();
  }

  // --- Button Listeners ---

  prevQBtn.addEventListener('click', () => {
    if (currentIdx > 0) renderQuestion(currentIdx - 1);
  });

  nextQBtn.addEventListener('click', () => {
    if (currentIdx < questions.length - 1) {
      renderQuestion(currentIdx + 1);
    } else {
      if (!isReviewMode) {
        showSubmitModal();
      }
    }
  });

  markReviewBtn.addEventListener('click', () => {
    if (markedForReview.has(currentIdx)) {
      markedForReview.delete(currentIdx);
    } else {
      markedForReview.add(currentIdx);
    }
    renderQuestion(currentIdx);
  });

  clearResponseBtn.addEventListener('click', () => {
    if (!isReviewMode && userAnswers[currentIdx] !== undefined) {
      delete userAnswers[currentIdx];
      renderQuestion(currentIdx);
      saveProgress();
    }
  });

  submitTestBtn.addEventListener('click', () => {
    showSubmitModal();
  });

  // --- Timer ---

  function startTimer() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      secondsRemaining--;
      if (secondsRemaining <= 0) {
        clearInterval(timerInterval);
        submitTest();
      } else {
        updateTimerDisplay();
      }
    }, 1000);
    updateTimerDisplay();
  }

  function updateTimerDisplay() {
    const mins = Math.floor(secondsRemaining / 60);
    const secs = secondsRemaining % 60;
    timerDisplay.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

    if (secondsRemaining <= 300) {
      timerBox.classList.add('urgent');
    } else {
      timerBox.classList.remove('urgent');
    }
  }

  // --- Submit & Score Calculation ---

  function showSubmitModal() {
    calculateResults();
    scoreModal.style.display = 'flex';
  }

  function calculateResults() {
    let correct = 0;
    let incorrect = 0;
    let unattempted = 0;
    let netScore = 0;
    let mistakes = [];
    let keyedCount = 0;
    let totalKeyedMarks = 0;
    let unscoredCount = 0;

    questions.forEach((q, idx) => {
      if (q.no_key) {
        unscoredCount++;
        return; // Unscored questions do not affect score, accuracy, or mistakes!
      }
      keyedCount++;
      totalKeyedMarks += q.marks;

      const userOpt = userAnswers[idx];
      if (userOpt === undefined) {
        unattempted++;
      } else if (userOpt === q.correct_option_id) {
        correct++;
        netScore += q.marks;
      } else {
        incorrect++;
        netScore += q.negative_marks; // negative_marks is already negative
        mistakes.push(idx); // Never includes unscored questions
      }
    });

    netScore = Math.max(0, Math.round(netScore * 100) / 100);
    const attempted = correct + incorrect;
    const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    const maxMarks = keyedCount > 0 ? totalKeyedMarks : testData.total_marks;
    const pct = maxMarks > 0 ? Math.round((netScore / maxMarks) * 100) : 0;

    const timeSpentSecs = totalDuration - secondsRemaining;
    const timeMins = Math.floor(timeSpentSecs / 60);
    const timeSecs = timeSpentSecs % 60;

    modalScoreVal.textContent = `${netScore} / ${maxMarks}`;
    const scoreLbl = document.getElementById('modalScoreLbl');
    if (scoreLbl) {
      if (unscoredCount > 0) {
        scoreLbl.textContent = `Score on ${keyedCount} keyed questions (${unscoredCount} unscored)`;
      } else {
        scoreLbl.textContent = 'Total Score';
      }
    }
    modalAccuracyVal.textContent = `${accuracy}%`;
    modalCorrectVal.textContent = correct;
    modalIncorrectVal.textContent = incorrect;
    modalUnattemptedVal.textContent = unattempted;
    modalTimeVal.textContent = `${timeMins.toString().padStart(2, '0')}:${timeSecs.toString().padStart(2, '0')}`;

    // Save finalized progress
    const progressData = {
      status: 'completed',
      score: netScore,
      totalMarks: testData.total_marks,
      pct: pct,
      correct: correct,
      incorrect: incorrect,
      unattempted: unattempted,
      accuracy: accuracy,
      mistakes: mistakes,
      userAnswers: userAnswers,
      completedAt: new Date().toISOString()
    };
    localStorage.setItem(`mock_progress_${testData.id}`, JSON.stringify(progressData));

    // Enable/disable retry mistakes button
    if (mistakes.length === 0) {
      modalRetryMistakesBtn.style.display = 'none';
    } else {
      modalRetryMistakesBtn.style.display = 'inline-flex';
      modalRetryMistakesBtn.textContent = `Retry ${mistakes.length} Mistakes Only`;
    }
  }

  function submitTest() {
    if (timerInterval) clearInterval(timerInterval);
    isReviewMode = true;
    timerDisplay.textContent = 'SUBMITTED';
    timerBox.classList.remove('urgent');
    submitTestBtn.textContent = 'Results Summary';
    showSubmitModal();
  }

  modalReviewBtn.addEventListener('click', () => {
    scoreModal.style.display = 'none';
    isReviewMode = true;
    renderQuestion(0);
  });

  modalRetryMistakesBtn.addEventListener('click', () => {
    scoreModal.style.display = 'none';
    const progKey = `mock_progress_${testData.id}`;
    const saved = JSON.parse(localStorage.getItem(progKey) || '{}');
    const mistakeIndices = saved.mistakes || [];

    if (mistakeIndices.length > 0) {
      // Filter questions array to only mistakes
      questions = mistakeIndices.map(i => questions[i]);
      userAnswers = {};
      visited.clear();
      markedForReview.clear();
      isReviewMode = false;
      currentIdx = 0;

      testData.title = `${testData.title} (Mistakes Retry)`;
      playerTitle.textContent = testData.title;

      renderSectionTabs();
      renderPalette();
      renderQuestion(0);

      secondsRemaining = questions.length * 60; // 1 min per question
      startTimer();
    }
  });

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Start initialization
  initPlayer();

})();
