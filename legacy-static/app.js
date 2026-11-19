// Mock Test Application Controller & Single Page Application Router
(function() {
  'use strict';

  // State
  let allTests = [];
  let categories = [];
  let currentCategorySlug = null;
  let currentTab = 'full';
  let currentSectionFilter = 'all';
  let bookmarks = new Set(JSON.parse(localStorage.getItem('mock_bookmarks') || '[]'));

  // DOM Elements
  const breadcrumbNav = document.getElementById('breadcrumbNav');
  const breadcrumbCurrent = document.getElementById('breadcrumbCurrent');
  const globalStatsRibbon = document.getElementById('globalStatsRibbon');
  const resumeBanner = document.getElementById('resumeBanner');
  const resumeTestTitle = document.getElementById('resumeTestTitle');
  const resumeTestMeta = document.getElementById('resumeTestMeta');
  const resumeTestBtn = document.getElementById('resumeTestBtn');
  const discardResumeBtn = document.getElementById('discardResumeBtn');

  // Views
  const homeView = document.getElementById('homeView');
  const categoryView = document.getElementById('categoryView');
  const categoryGrid = document.getElementById('categoryGrid');
  const catBannerTitle = document.getElementById('catBannerTitle');
  const catBannerStats = document.getElementById('catBannerStats');
  const catBannerIcon = document.getElementById('catBannerIcon');
  const categoryTabs = document.getElementById('categoryTabs');
  const sectionalFiltersBar = document.getElementById('sectionalFiltersBar');
  const testGrid = document.getElementById('testGrid');

  // Filters
  const searchInput = document.getElementById('searchInput');
  const filterTier = document.getElementById('filterTier');
  const filterLang = document.getElementById('filterLang');
  const filterStatus = document.getElementById('filterStatus');
  const filterSort = document.getElementById('filterSort');
  const visibleCount = document.getElementById('visibleCount');
  const resetFiltersBtn = document.getElementById('resetFiltersBtn');

  // Stats
  const statTotalTests = document.getElementById('statTotalTests');
  const statCompleted = document.getElementById('statCompleted');
  const statAvgScore = document.getElementById('statAvgScore');
  const statBookmarked = document.getElementById('statBookmarked');

  // Theme Management
  const themeToggleBtn = document.getElementById('themeToggleBtn');
  const currentTheme = localStorage.getItem('mock_theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', currentTheme);
  updateThemeIcon(currentTheme);

  themeToggleBtn.addEventListener('click', () => {
    const active = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', active);
    localStorage.setItem('mock_theme', active);
    updateThemeIcon(active);
  });

  function updateThemeIcon(theme) {
    themeToggleBtn.innerHTML = theme === 'dark' ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
  }

  // Export / Import Progress
  const exportProgressBtn = document.getElementById('exportProgressBtn');
  const importProgressBtn = document.getElementById('importProgressBtn');
  const importFileInput = document.getElementById('importFileInput');

  exportProgressBtn.addEventListener('click', () => {
    const progressData = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('mock_progress_') || key.startsWith('mock_session_') || key === 'mock_bookmarks')) {
        progressData[key] = localStorage.getItem(key);
      }
    }
    const blob = new Blob([JSON.stringify(progressData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mock_study_progress_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  importProgressBtn.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result);
        Object.keys(data).forEach(k => localStorage.setItem(k, data[k]));
        bookmarks = new Set(JSON.parse(localStorage.getItem('mock_bookmarks') || '[]'));
        alert('Study progress imported successfully!');
        window.location.reload();
      } catch (err) {
        alert('Invalid JSON file: ' + err.message);
      }
    };
    reader.readAsText(file);
  });

  // Resume Banner check
  function checkResumeBanner() {
    let latestSession = null;
    let latestTest = null;
    let latestTime = 0;

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('mock_session_')) {
        try {
          const sess = JSON.parse(localStorage.getItem(key));
          if (sess && sess.timestamp && sess.timestamp > latestTime && !sess.completed) {
            latestTime = sess.timestamp;
            latestSession = sess;
            const testId = key.replace('mock_session_', '');
            latestTest = allTests.find(t => t.id === testId);
          }
        } catch (e) {}
      }
    }

    if (latestSession && latestTest) {
      resumeBanner.style.display = 'flex';
      resumeTestTitle.textContent = latestTest.title;
      const mins = Math.round(latestSession.secondsRemaining / 60);
      const qNum = (latestSession.currentIdx || 0) + 1;
      resumeTestMeta.textContent = `Question ${qNum} of ${latestTest.q_count} • ${mins} mins remaining • Last active ${new Date(latestSession.timestamp).toLocaleTimeString()}`;
      resumeTestBtn.href = `player.html?file=${encodeURIComponent(latestTest.file)}&resume=1`;

      discardResumeBtn.onclick = () => {
        if (confirm('Discard in-progress session for this test?')) {
          localStorage.removeItem(`mock_session_${latestTest.id}`);
          resumeBanner.style.display = 'none';
        }
      };
    } else {
      resumeBanner.style.display = 'none';
    }
  }

  // Load Main Index
  async function initApp() {
    try {
      const [idxRes, catRes] = await Promise.all([
        fetch('data/index.json'),
        fetch('data/categories.json')
      ]);

      if (!idxRes.ok) throw new Error(`HTTP ${idxRes.status}`);
      allTests = await idxRes.json();
      categories = catRes.ok ? await catRes.json() : [];

      updateGlobalStats();
      checkResumeBanner();

      // Listen to Hash Changes for SPA routing
      window.addEventListener('hashchange', handleRoute);
      handleRoute();

    } catch (err) {
      categoryGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 3rem; color: var(--danger);">
          <i class="fas fa-exclamation-triangle fa-2x"></i>
          <p style="margin-top: 1rem; font-weight: 600;">Failed to load mock tests (${err.message})</p>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.5rem;">Ensure build.py has compiled data/index.json.</p>
        </div>
      `;
    }
  }

  function getTestProgress(testId) {
    const raw = localStorage.getItem(`mock_progress_${testId}`);
    return raw ? JSON.parse(raw) : null;
  }

  function updateGlobalStats() {
    statTotalTests.textContent = allTests.length.toLocaleString();
    statBookmarked.textContent = bookmarks.size.toLocaleString();

    let completedCount = 0;
    let totalScorePct = 0;

    allTests.forEach(t => {
      const prog = getTestProgress(t.id);
      if (prog && prog.status === 'completed') {
        completedCount++;
        totalScorePct += (prog.pct || 0);
      }
    });

    statCompleted.textContent = completedCount.toLocaleString();
    statAvgScore.textContent = completedCount > 0 ? `${Math.round(totalScorePct / completedCount)}%` : '-';
  }

  // Router: #/ (Home) or #/c/<category_slug> (Category View)
  function handleRoute() {
    const hash = window.location.hash || '#/';
    if (hash.startsWith('#/c/')) {
      const catSlug = hash.replace('#/c/', '').split('?')[0];
      showCategoryView(catSlug);
    } else {
      showHomeView();
    }
  }

  // --- VIEW 1: HOME ---
  function showHomeView() {
    currentCategorySlug = null;
    breadcrumbNav.style.display = 'none';
    globalStatsRibbon.style.display = 'grid';
    homeView.style.display = 'block';
    categoryView.style.display = 'none';

    renderCategoryCards();
  }

  const CATEGORY_META = {
    "SSC_CGL": {
      name: "SSC CGL",
      icon: "fa-graduation-cap",
      color: "var(--primary)",
      desc: "Combined Graduate Level Examination — Tier-1 & Tier-2 Full Mocks"
    },
    "SSC_Stenographer": {
      name: "SSC Stenographer",
      icon: "fa-feather-alt",
      color: "var(--purple)",
      desc: "Stenographer Grade C & D — 200 Questions Full Mock Tests"
    },
    "Other_Exams": {
      name: "Other Exams",
      icon: "fa-landmark",
      color: "var(--warning)",
      desc: "SSC CHSL, SSC GD, and Allied Competitive Examination Mocks"
    },
    "Subject_Practice": {
      name: "Subject Practice",
      icon: "fa-brain",
      color: "#10b981",
      desc: "Comprehensive Subject & Topic Drills (Quant, Reasoning, English, GA, Computer)"
    },
    "Current_Affairs": {
      name: "Current Affairs",
      icon: "fa-newspaper",
      color: "#06b6d4",
      desc: "Monthly Advanced GK & General Awareness Practice Tests"
    }
  };

  function renderCategoryCards() {
    const catGroups = {};
    allTests.forEach(t => {
      const slug = t.category.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!catGroups[slug]) {
        catGroups[slug] = [];
      }
      catGroups[slug].append = catGroups[slug].push(t);
    });

    const definedOrder = ["SSC_CGL", "SSC_Stenographer", "Subject_Practice", "Current_Affairs", "Other_Exams"];
    const orderedSlugs = Array.from(new Set([...definedOrder, ...Object.keys(catGroups)]));

    categoryGrid.innerHTML = orderedSlugs.map(slug => {
      const tests = catGroups[slug] || [];
      if (tests.length === 0) return '';
      const meta = CATEGORY_META[slug] || {
        name: slug.replace(/_/g, ' '),
        icon: "fa-book",
        color: "var(--primary)",
        desc: "Examination Practice Tests"
      };

      // Progress calculations
      let completedCount = 0;
      let totalPct = 0;
      tests.forEach(t => {
        const prog = getTestProgress(t.id);
        if (prog && prog.status === 'completed') {
          completedCount++;
          totalPct += (prog.pct || 0);
        }
      });

      const avgScore = completedCount > 0 ? `${Math.round(totalPct / completedCount)}%` : '-';
      const progressPct = tests.length > 0 ? Math.round((completedCount / tests.length) * 100) : 0;

      // Type counts
      const typeCounts = {};
      tests.forEach(t => {
        typeCounts[t.test_type] = (typeCounts[t.test_type] || 0) + 1;
      });

      const typeBadges = Object.keys(typeCounts).map(tp => {
        const label = tp.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase());
        return `<span class="type-pill">${typeCounts[tp]} ${label}</span>`;
      }).join(' ');

      return `
        <div class="category-card" onclick="window.location.hash='#/c/${slug}'">
          <div class="cat-card-header">
            <div class="cat-icon" style="background:${meta.color}">
              <i class="fas ${meta.icon}"></i>
            </div>
            <div>
              <h3 class="cat-name">${meta.name}</h3>
              <div class="cat-badge-count">${tests.length} Tests Available</div>
            </div>
          </div>

          <p class="cat-desc">${meta.desc}</p>

          <div class="cat-types-row">
            ${typeBadges}
          </div>

          <div class="cat-stats-row">
            <div class="cat-stat">
              <span class="cat-stat-lbl">Completed</span>
              <span class="cat-stat-val">${completedCount} / ${tests.length}</span>
            </div>
            <div class="cat-stat">
              <span class="cat-stat-lbl">Average Score</span>
              <span class="cat-stat-val">${avgScore}</span>
            </div>
          </div>

          <div class="progress-bar-wrap">
            <div class="progress-bar-fill" style="width: ${progressPct}%; background:${meta.color}"></div>
          </div>

          <div class="cat-card-footer">
            <span>Progress: <strong>${progressPct}%</strong></span>
            <a href="#/c/${slug}" class="btn btn-sm btn-primary">
              Explore Tests <i class="fas fa-arrow-right"></i>
            </a>
          </div>
        </div>
      `;
    }).join('');
  }

  // --- VIEW 2: CATEGORY DETAIL ---
  function showCategoryView(catSlug) {
    currentCategorySlug = catSlug;
    const catTests = allTests.filter(t => t.category.replace(/[^a-zA-Z0-9_-]/g, '_') === catSlug);

    if (catTests.length === 0) {
      window.location.hash = '#/';
      return;
    }

    const meta = CATEGORY_META[catSlug] || {
      name: catSlug.replace(/_/g, ' '),
      icon: "fa-book",
      color: "var(--primary)"
    };

    // Breadcrumbs
    breadcrumbNav.style.display = 'flex';
    breadcrumbCurrent.textContent = meta.name;
    globalStatsRibbon.style.display = 'none';
    homeView.style.display = 'none';
    categoryView.style.display = 'block';

    // Banner
    catBannerTitle.textContent = meta.name;
    catBannerIcon.innerHTML = `<i class="fas ${meta.icon}"></i>`;
    catBannerIcon.style.background = meta.color;

    // Progress
    let completedCount = 0;
    catTests.forEach(t => {
      const prog = getTestProgress(t.id);
      if (prog && prog.status === 'completed') completedCount++;
    });
    const progPct = Math.round((completedCount / catTests.length) * 100);
    catBannerStats.textContent = `${catTests.length} Tests • ${completedCount} Completed • ${progPct}% Practice Progress`;

    // Configure and hide empty tabs
    setupCategoryTabs(catTests);

    // Initial render
    renderCategoryTests(catTests);
  }

  function setupCategoryTabs(catTests) {
    const tabs = [
      { id: 'full', el: document.getElementById('tabFull'), check: t => t.test_type === 'full' },
      { id: 'sectional', el: document.getElementById('tabSectional'), check: t => t.has_sections === true && !t.sections_unknown },
      { id: 'subject', el: document.getElementById('tabSubject'), check: t => t.test_type === 'subject' },
      { id: 'topic', el: document.getElementById('tabTopic'), check: t => t.test_type === 'topic' },
      { id: 'previous_year', el: document.getElementById('tabPYQ'), check: t => t.test_type === 'previous_year' },
    ];

    let availableTabs = [];
    tabs.forEach(tab => {
      const hasAny = catTests.some(tab.check);
      if (hasAny) {
        tab.el.style.display = 'inline-flex';
        availableTabs.push(tab.id);
      } else {
        tab.el.style.display = 'none';
      }
    });

    // If current tab is not available in this category, switch to the first available tab
    if (!availableTabs.includes(currentTab)) {
      currentTab = availableTabs[0] || 'full';
    }

    // Set active tab UI
    tabs.forEach(tab => {
      if (tab.id === currentTab) {
        tab.el.classList.add('active');
      } else {
        tab.el.classList.remove('active');
      }
    });

    // Toggle Sectional Filters Bar visibility
    sectionalFiltersBar.style.display = (currentTab === 'sectional') ? 'flex' : 'none';

    // Tab Click handlers
    tabs.forEach(tab => {
      tab.el.onclick = () => {
        currentTab = tab.id;
        tabs.forEach(tb => tb.el.classList.toggle('active', tb.id === currentTab));
        sectionalFiltersBar.style.display = (currentTab === 'sectional') ? 'flex' : 'none';
        renderCategoryTests(catTests);
      };
    });

    // Sectional pill click handlers
    document.querySelectorAll('.sec-pill').forEach(pill => {
      pill.onclick = () => {
        document.querySelectorAll('.sec-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        currentSectionFilter = pill.getAttribute('data-section');
        renderCategoryTests(catTests);
      };
    });
  }

  function renderCategoryTests(catTests) {
    let filtered = catTests.slice();

    // 1. Tab filter
    if (currentTab === 'sectional') {
      // Must have known sections
      filtered = filtered.filter(t => t.has_sections === true && !t.sections_unknown);
    } else {
      filtered = filtered.filter(t => t.test_type === currentTab);
    }

    // 2. Section filter under Sectional Practice tab
    if (currentTab === 'sectional' && currentSectionFilter !== 'all') {
      filtered = filtered.filter(t => {
        if (!t.sections) return false;
        return t.sections.some(s => {
          const sName = s.name.toLowerCase();
          const filterLower = currentSectionFilter.toLowerCase();
          return sName.includes(filterLower);
        });
      });
    }

    // 3. Search input
    const q = searchInput.value.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter(t => {
        return (t.title && t.title.toLowerCase().includes(q)) ||
               (t.subject && t.subject.toLowerCase().includes(q)) ||
               (t.topic && t.topic.toLowerCase().includes(q)) ||
               (t.series && t.series.toLowerCase().includes(q));
      });
    }

    // 4. Tier filter
    const selTier = filterTier.value;
    if (selTier !== 'all') {
      filtered = filtered.filter(t => t.tier === selTier);
    }

    // 5. Language filter
    const selLang = filterLang.value;
    if (selLang !== 'all') {
      filtered = filtered.filter(t => t.language === selLang);
    }

    // 6. Status filter
    const selStatus = filterStatus.value;
    if (selStatus !== 'all') {
      filtered = filtered.filter(t => {
        const prog = getTestProgress(t.id);
        const hasSession = localStorage.getItem(`mock_session_${t.id}`);
        if (selStatus === 'completed') return prog && prog.status === 'completed';
        if (selStatus === 'in_progress') return hasSession && (!prog || prog.status !== 'completed');
        if (selStatus === 'not_started') return !prog && !hasSession;
        if (selStatus === 'bookmarked') return bookmarks.has(t.id);
        return true;
      });
    }

    // 7. Sort
    const sortVal = filterSort.value;
    filtered.sort((a, b) => {
      if (sortVal === 'mock_asc') return (a.mock_no || 0) - (b.mock_no || 0);
      if (sortVal === 'mock_desc') return (b.mock_no || 0) - (a.mock_no || 0);
      if (sortVal === 'title_asc') return a.title.localeCompare(b.title);
      if (sortVal === 'q_desc') return b.q_count - a.q_count;
      return 0;
    });

    visibleCount.textContent = filtered.length;

    if (filtered.length === 0) {
      testGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
          <i class="fas fa-search fa-3x" style="opacity: 0.3; margin-bottom: 1rem;"></i>
          <p style="font-weight: 600; font-size: 1.1rem;">No tests match the selected filters</p>
          <p style="font-size: 0.9rem; margin-top: 0.5rem;">Try resetting your search query or adjusting the filters.</p>
        </div>
      `;
      return;
    }

    testGrid.innerHTML = filtered.map(t => renderTestCard(t)).join('');
    attachCardListeners();
  }

  function renderTestCard(t) {
    const isBookmarked = bookmarks.has(t.id);
    const prog = getTestProgress(t.id);
    const hasSession = localStorage.getItem(`mock_session_${t.id}`);

    // Format Duration
    const mins = Math.round(t.duration / 60);
    const durStr = mins >= 60 ? `${Math.floor(mins / 60)} hr ${mins % 60 ? mins % 60 + ' min' : ''}` : `${mins} mins`;

    // Format Marks display
    let marksDisplay = `${t.marks} Marks`;
    if (t.tier === 'Tier-2' && t.q_count === 150) {
      marksDisplay = `390 (+60 qualifying)`;
    }

    // Format Question Count
    const qCountDisplay = (t.has_partial_key && t.keyed_count) ? `${t.q_count} Qs (${t.keyed_count} scored)` : `${t.q_count} Questions`;

    // Badges array
    const badges = [];
    if (t.has_partial_key) {
      badges.push(`<span class="badge badge-partial" title="Questions without key are scored practice-only"><i class="fas fa-info-circle"></i> Partial answer key</span>`);
    }
    if (t.has_images) {
      badges.push(`<span class="badge badge-images" title="Questions contain images hosted on CDN"><i class="fas fa-image"></i> needs internet for images</span>`);
    }
    if (t.duration_source && t.duration_source !== 'original' && t.original_duration) {
      const origMins = Math.round(t.original_duration / 60);
      badges.push(`<span class="badge badge-adjusted" title="Original countdown timer value adjusted"><i class="fas fa-clock"></i> adjusted from ${origMins} min</span>`);
    }
    if (t.marks_estimated) {
      badges.push(`<span class="badge badge-assumed" title="Marking scheme verified from official exam pattern"><i class="fas fa-check-double"></i> marks assumed</span>`);
    }

    // Status pill
    let statusPill = '';
    let actionBtn = `<a href="player.html?file=${encodeURIComponent(t.file)}" class="btn btn-sm btn-primary">Start Test</a>`;

    if (prog && prog.status === 'completed') {
      statusPill = `<span class="status-pill status-completed"><i class="fas fa-check"></i> ${prog.score} / ${t.marks} (${prog.pct}%)</span>`;
      actionBtn = `
        <a href="player.html?file=${encodeURIComponent(t.file)}&review=1" class="btn btn-sm btn-outline">Review</a>
        <a href="player.html?file=${encodeURIComponent(t.file)}" class="btn btn-sm btn-primary">Retake</a>
      `;
    } else if (hasSession) {
      statusPill = `<span class="status-pill status-in-progress"><i class="fas fa-clock"></i> In Progress</span>`;
      actionBtn = `<a href="player.html?file=${encodeURIComponent(t.file)}&resume=1" class="btn btn-sm btn-primary"><i class="fas fa-play"></i> Resume</a>`;
    }

    // If Sectional practice tab is active, provide button to open only that section
    let sectionalButton = '';
    if (currentTab === 'sectional') {
      const secParam = currentSectionFilter !== 'all' ? `&section=${encodeURIComponent(currentSectionFilter)}` : '';
      actionBtn = `<a href="player.html?file=${encodeURIComponent(t.file)}${secParam}" class="btn btn-sm btn-primary">Start Sectional</a>`;
    }

    return `
      <div class="test-card" data-id="${t.id}">
        <div class="test-card-top">
          <div class="test-meta-pills">
            <span class="meta-pill tier-pill">${t.tier || 'General'}</span>
            <span class="meta-pill lang-pill">${t.language}</span>
            ${statusPill}
          </div>
          <button class="bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-id="${t.id}" title="Bookmark this test">
            <i class="${isBookmarked ? 'fas' : 'far'} fa-star"></i>
          </button>
        </div>

        <h4 class="test-title" title="${t.title}">${t.title}</h4>

        <div class="test-info-grid">
          <div class="test-info-item">
            <i class="fas fa-question-circle"></i> ${qCountDisplay}
          </div>
          <div class="test-info-item">
            <i class="fas fa-stopwatch"></i> ${durStr}
          </div>
          <div class="test-info-item">
            <i class="fas fa-award"></i> ${marksDisplay}
          </div>
          <div class="test-info-item">
            <i class="fas fa-layer-group"></i> ${t.subject || 'All Subjects'}
          </div>
        </div>

        <div class="test-badges-row">
          ${badges.join(' ')}
        </div>

        <div class="test-card-actions">
          ${actionBtn}
        </div>
      </div>
    `;
  }

  function attachCardListeners() {
    document.querySelectorAll('.bookmark-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-id');
        if (bookmarks.has(id)) {
          bookmarks.delete(id);
          btn.classList.remove('bookmarked');
          btn.querySelector('i').className = 'far fa-star';
        } else {
          bookmarks.add(id);
          btn.classList.add('bookmarked');
          btn.querySelector('i').className = 'fas fa-star';
        }
        localStorage.setItem('mock_bookmarks', JSON.stringify(Array.from(bookmarks)));
        statBookmarked.textContent = bookmarks.size.toLocaleString();
      };
    });
  }

  // Filter Event Listeners
  [searchInput, filterTier, filterLang, filterStatus, filterSort].forEach(el => {
    el.addEventListener('input', () => {
      const catTests = allTests.filter(t => t.category.replace(/[^a-zA-Z0-9_-]/g, '_') === currentCategorySlug);
      renderCategoryTests(catTests);
    });
  });

  resetFiltersBtn.addEventListener('click', () => {
    searchInput.value = '';
    filterTier.value = 'all';
    filterLang.value = 'all';
    filterStatus.value = 'all';
    filterSort.value = 'mock_asc';
    currentSectionFilter = 'all';
    document.querySelectorAll('.sec-pill').forEach((p, i) => p.classList.toggle('active', i === 0));
    const catTests = allTests.filter(t => t.category.replace(/[^a-zA-Z0-9_-]/g, '_') === currentCategorySlug);
    renderCategoryTests(catTests);
  });

  // Start App
  initApp();

})();
