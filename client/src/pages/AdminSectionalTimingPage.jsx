import React, { useState, useEffect } from 'react';

export default function AdminSectionalTimingPage({ onBack, showSuccess, showError }) {
  const [categories, setCategories] = useState([]);
  const [testTypes, setTestTypes] = useState([]);
  
  // Single test timing editor state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selectedTestId, setSelectedTestId] = useState(null);
  const [testDetails, setTestDetails] = useState(null);
  const [loadingTest, setLoadingTest] = useState(false);
  const [savingTiming, setSavingTiming] = useState(false);
  const [timingMode, setTimingMode] = useState('overall');
  const [sectionDurations, setSectionDurations] = useState({});

  // Bulk timing editor state
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkTestType, setBulkTestType] = useState('');
  const [bulkTimingMode, setBulkTimingMode] = useState('sectional');
  const [bulkSectionDurationMin, setBulkSectionDurationMin] = useState(15);
  const [runningBulk, setRunningBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  useEffect(() => {
    // Load filter options
    fetch('/api/tests/filters')
      .then((res) => res.json())
      .then((data) => {
        setCategories(data.categories || []);
        setTestTypes(data.testTypes || []);
      })
      .catch((err) => console.error('Failed to load filters:', err));
  }, []);

  // Search tests
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/tests?search=${encodeURIComponent(searchQuery.trim())}&limit=10`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data.tests || []);
        }
      } catch (err) {
        console.error('Search error:', err);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Load selected test sections
  const loadTestSections = async (id) => {
    setLoadingTest(true);
    setSelectedTestId(id);
    setTestDetails(null);
    try {
      const res = await fetch(`/api/tests/${encodeURIComponent(id)}/sections`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to load test sections');
      }
      const data = await res.json();
      setTestDetails(data);
      setTimingMode(data.timingMode || 'overall');
      const durs = {};
      data.sections.forEach((s) => {
        durs[s.name] = Math.round((s.durationSeconds || 900) / 60);
      });
      setSectionDurations(durs);
    } catch (err) {
      if (showError) showError(err.message);
    } finally {
      setLoadingTest(false);
    }
  };

  const handleSaveSingleTiming = async (e) => {
    e.preventDefault();
    if (!selectedTestId) return;

    if (timingMode === 'sectional' && testDetails?.isSingleSection) {
      if (showError) showError('Sectional timing is impossible for tests with only one section (General).');
      return;
    }

    setSavingTiming(true);
    try {
      const durationsInSeconds = {};
      Object.entries(sectionDurations).forEach(([name, min]) => {
        durationsInSeconds[name] = Math.max(1, Number(min) || 15) * 60;
      });

      const res = await fetch(`/api/tests/${encodeURIComponent(selectedTestId)}/timing`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timingMode,
          sectionDurations: timingMode === 'sectional' ? durationsInSeconds : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update timing mode');

      if (showSuccess) showSuccess(data.message || 'Timing configuration updated successfully');
      loadTestSections(selectedTestId);
    } catch (err) {
      if (showError) showError(err.message);
    } finally {
      setSavingTiming(false);
    }
  };

  const handleBulkApply = async (e) => {
    e.preventDefault();
    if (!bulkTimingMode) return;

    setRunningBulk(true);
    setBulkResult(null);
    try {
      const res = await fetch('/api/tests/bulk-timing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: bulkCategory || null,
          testType: bulkTestType || null,
          timingMode: bulkTimingMode,
          sectionDurationSeconds: Number(bulkSectionDurationMin) * 60,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to apply bulk timing');

      setBulkResult(data);
      if (showSuccess) showSuccess(data.message);
    } catch (err) {
      if (showError) showError(err.message);
    } finally {
      setRunningBulk(false);
    }
  };

  return (
    <div style={styles.container}>
      {/* Top Header */}
      <div style={styles.headerRow}>
        <div>
          <h1 style={styles.pageTitle}>
            <i className="fa-solid fa-stopwatch-20" style={{ color: '#c96442', marginRight: '10px' }}></i>
            Sectional Timing Administration
          </h1>
          <p style={styles.pageSubtitle}>
            Configure overall exam timers vs strictly sequential sectional timers and custom per-section limits.
          </p>
        </div>
        <button onClick={onBack} style={styles.btnSecondary}>
          <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i> Back
        </button>
      </div>

      <div style={styles.twoColGrid}>
        {/* Left Column: Single Test Editor */}
        <div style={styles.card}>
          <h3 style={styles.cardTitle}>
            <i className="fa-solid fa-sliders" style={{ color: '#c96442', marginRight: '8px' }}></i>
            Single Test Timing Editor
          </h3>
          <p style={styles.cardSub}>Search any mock test to configure or override its sectional timings.</p>

          {/* Search Input */}
          <div style={styles.searchWrapper}>
            <i className="fa-solid fa-magnifying-glass" style={styles.searchIcon}></i>
            <input
              type="text"
              placeholder="Search mock test by name or ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={styles.searchInput}
            />
          </div>

          {/* Search Results Dropdown */}
          {searchResults.length > 0 && !selectedTestId && (
            <div style={styles.searchResultsBox}>
              {searchResults.map((t) => (
                <div
                  key={t.id}
                  onClick={() => {
                    loadTestSections(t.id);
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  style={styles.searchResultItem}
                >
                  <div style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '13px' }}>
                    {t.displayTitle || t.title}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    {t.category} • {t.totalQuestions} Questions
                  </div>
                </div>
              ))}
            </div>
          )}

          {loadingTest && (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
              <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '8px' }}></i> Loading test configuration...
            </div>
          )}

          {testDetails && (
            <form onSubmit={handleSaveSingleTiming} style={{ marginTop: '16px' }}>
              <div style={styles.selectedTestHeader}>
                <div>
                  <h4 style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)' }}>
                    {testDetails.title}
                  </h4>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Category: {testDetails.category} • Type: {testDetails.testType}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTestId(null);
                    setTestDetails(null);
                  }}
                  style={styles.btnSmall}
                >
                  Change Test
                </button>
              </div>

              {/* Single Section Warning Banner */}
              {testDetails.isSingleSection && (
                <div style={styles.warningBanner}>
                  <i className="fa-solid fa-triangle-exclamation" style={{ color: '#d97706', fontSize: '16px', marginTop: '2px' }}></i>
                  <div>
                    <div style={{ fontWeight: 600, color: '#92400e', fontSize: '13px' }}>
                      Sectional Timing Impossible
                    </div>
                    <div style={{ color: '#b45309', fontSize: '12px', marginTop: '2px' }}>
                      This test only contains a single "General" section. Sectional mode requires at least two distinct sections to divide duration and enforce sequential locking.
                    </div>
                  </div>
                </div>
              )}

              {/* Timing Mode Choice */}
              <div style={{ margin: '16px 0' }}>
                <label style={styles.fieldLabel}>Timing Mode:</label>
                <div style={styles.radioGroup}>
                  <label style={styles.radioLabel}>
                    <input
                      type="radio"
                      name="timingMode"
                      value="overall"
                      checked={timingMode === 'overall'}
                      onChange={() => setTimingMode('overall')}
                    />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13px' }}>Overall Duration</div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Free movement across sections under one unified timer</div>
                    </div>
                  </label>

                  <label style={{ ...styles.radioLabel, ...(testDetails.isSingleSection ? { opacity: 0.5, cursor: 'not-allowed' } : {}) }}>
                    <input
                      type="radio"
                      name="timingMode"
                      value="sectional"
                      disabled={testDetails.isSingleSection}
                      checked={timingMode === 'sectional'}
                      onChange={() => setTimingMode('sectional')}
                    />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13px' }}>Strict Sectional Timing</div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Sections are locked sequentially with dedicated countdown timers</div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Section Durations Editor */}
              {timingMode === 'sectional' && (
                <div style={{ margin: '16px 0' }}>
                  <label style={styles.fieldLabel}>Per-Section Durations (Minutes):</label>
                  <div style={styles.sectionsList}>
                    {testDetails.sections.map((s, idx) => (
                      <div key={s.name} style={styles.sectionRow}>
                        <span style={styles.sectionName}>
                          {idx + 1}. {s.name}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input
                            type="number"
                            min="1"
                            max="180"
                            value={sectionDurations[s.name] || 15}
                            onChange={(e) => {
                              const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                              setSectionDurations((prev) => ({ ...prev, [s.name]: val }));
                            }}
                            style={styles.durationInput}
                          />
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>min</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={savingTiming || (timingMode === 'sectional' && testDetails.isSingleSection)}
                style={styles.btnPrimary}
              >
                {savingTiming ? 'Saving Configuration...' : 'Apply Timing Mode'}
              </button>
            </form>
          )}
        </div>

        {/* Right Column: Bulk Timing Controls */}
        <div style={styles.card}>
          <h3 style={styles.cardTitle}>
            <i className="fa-solid fa-boxes-stacked" style={{ color: '#c96442', marginRight: '8px' }}></i>
            Bulk Timing Configuration
          </h3>
          <p style={styles.cardSub}>
            Apply timing mode updates in bulk across entire categories or mock test types.
          </p>

          <form onSubmit={handleBulkApply}>
            <div style={{ marginBottom: '12px' }}>
              <label style={styles.fieldLabel}>Category (Optional - all if blank):</label>
              <select
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                style={styles.selectInput}
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.category} value={c.category}>
                    {c.category} ({c.count} tests)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={styles.fieldLabel}>Test Type (Optional - all if blank):</label>
              <select
                value={bulkTestType}
                onChange={(e) => setBulkTestType(e.target.value)}
                style={styles.selectInput}
              >
                <option value="">All Types</option>
                {testTypes.map((t) => (
                  <option key={t.test_type} value={t.test_type}>
                    {t.test_type} ({t.count} tests)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={styles.fieldLabel}>Target Timing Mode:</label>
              <select
                value={bulkTimingMode}
                onChange={(e) => setBulkTimingMode(e.target.value)}
                style={styles.selectInput}
              >
                <option value="overall">Overall Exam Duration</option>
                <option value="sectional">Strict Sectional Timing</option>
              </select>
            </div>

            {bulkTimingMode === 'sectional' && (
              <div style={{ marginBottom: '16px' }}>
                <label style={styles.fieldLabel}>Default Duration per Section (Minutes):</label>
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={bulkSectionDurationMin}
                  onChange={(e) => setBulkSectionDurationMin(Math.max(1, parseInt(e.target.value, 10) || 15))}
                  style={styles.searchInput}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={runningBulk}
              style={{ ...styles.btnPrimary, backgroundColor: '#059669' }}
            >
              {runningBulk ? (
                <span><i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '6px' }}></i>Applying Bulk Update...</span>
              ) : (
                <span><i className="fa-solid fa-bolt" style={{ marginRight: '6px' }}></i>Execute Bulk Timing Mode</span>
              )}
            </button>
          </form>

          {bulkResult && (
            <div style={styles.bulkResultBox}>
              <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>
                <i className="fa-solid fa-circle-check" style={{ color: '#16a34a', marginRight: '6px' }}></i>
                Bulk Update Completed
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                {bulkResult.message}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '24px 16px',
  },
  headerRow: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: '24px',
  },
  pageTitle: {
    fontSize: '22px',
    fontWeight: 700,
    color: 'var(--text-main)',
    margin: 0,
  },
  pageSubtitle: {
    fontSize: '13px',
    color: 'var(--text-muted)',
    margin: '4px 0 0 0',
  },
  twoColGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))',
    gap: '24px',
  },
  card: {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-md)',
    padding: '20px',
    boxShadow: 'var(--shadow-sm)',
  },
  cardTitle: {
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--text-main)',
    margin: 0,
  },
  cardSub: {
    fontSize: '12.5px',
    color: 'var(--text-muted)',
    margin: '4px 0 16px 0',
  },
  searchWrapper: {
    position: 'relative',
    marginBottom: '10px',
  },
  searchIcon: {
    position: 'absolute',
    left: '12px',
    top: '50%',
    transform: 'translateY(-50%)',
    color: 'var(--text-subtle)',
    fontSize: '14px',
  },
  searchInput: {
    width: '100%',
    padding: '9px 12px 9px 36px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    fontSize: '13px',
    boxSizing: 'border-box',
  },
  searchResultsBox: {
    maxHeight: '200px',
    overflowY: 'auto',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-surface)',
    marginBottom: '16px',
  },
  searchResultItem: {
    padding: '8px 12px',
    borderBottom: '1px solid var(--border-subtle)',
    cursor: 'pointer',
    transition: 'background-color 0.15s ease',
  },
  selectedTestHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px',
    backgroundColor: 'var(--bg-subtle)',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-subtle)',
    marginBottom: '12px',
  },
  warningBanner: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    backgroundColor: '#fffbeb',
    border: '1px solid #fef3c7',
    borderRadius: 'var(--radius-sm)',
    padding: '12px',
    margin: '12px 0',
  },
  fieldLabel: {
    display: 'block',
    fontSize: '12.5px',
    fontWeight: 600,
    color: 'var(--text-main)',
    marginBottom: '6px',
  },
  radioGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  radioLabel: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    padding: '10px 12px',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-subtle)',
    cursor: 'pointer',
  },
  sectionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '10px',
    backgroundColor: 'var(--bg-subtle)',
    borderRadius: 'var(--radius-sm)',
  },
  sectionRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '6px 0',
    borderBottom: '1px solid var(--border-subtle)',
  },
  sectionName: {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-main)',
  },
  durationInput: {
    width: '60px',
    padding: '4px 8px',
    borderRadius: '4px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '13px',
    textAlign: 'center',
  },
  selectInput: {
    width: '100%',
    padding: '9px 12px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    fontSize: '13px',
  },
  btnPrimary: {
    padding: '9px 16px',
    borderRadius: 'var(--radius-sm)',
    border: 'none',
    backgroundColor: 'var(--accent)',
    color: '#ffffff',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    width: '100%',
    marginTop: '12px',
  },
  btnSecondary: {
    padding: '8px 14px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '13px',
    fontWeight: 500,
    cursor: 'pointer',
  },
  btnSmall: {
    padding: '4px 8px',
    borderRadius: '4px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-muted)',
    fontSize: '11px',
    cursor: 'pointer',
  },
  bulkResultBox: {
    marginTop: '16px',
    padding: '12px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
  },
};
