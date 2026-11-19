import React, { useState, useEffect } from 'react';
import TestCard from '../components/TestCard';

export default function LibraryPage({ user, onStartTest }) {
  const [tests, setTests] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 24, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [queryTime, setQueryTime] = useState(null);
  const [filterMeta, setFilterMeta] = useState({ categories: [], testTypes: [], subjects: [] });

  // Filters state
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedType, setSelectedType] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState('');
  const [attemptedFilter, setAttemptedFilter] = useState('all'); // 'all' | 'false' (not attempted) | 'true' (attempted)
  const [showHidden, setShowHidden] = useState(false); // Admin toggle
  const [sortBy, setSortBy] = useState('newest');
  const [currentPage, setCurrentPage] = useState(1);

  const isAdmin = user?.role === 'admin';

  // Fetch filter metadata on mount
  useEffect(() => {
    fetch('/api/tests/filters')
      .then((res) => res.json())
      .then((data) => setFilterMeta(data))
      .catch((err) => console.error('Failed to load filter metadata:', err));
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Reset to page 1 on filter changes
  const handleFilterChange = (setter, value) => {
    setter(value);
    setCurrentPage(1);
  };

  const fetchTests = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: currentPage,
        limit: 24,
        sort: sortBy,
      });

      if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim());
      if (selectedCategory) params.append('category', selectedCategory);
      if (selectedType) params.append('test_type', selectedType);
      if (selectedSubject) params.append('subject', selectedSubject);
      if (selectedLanguage) params.append('language', selectedLanguage);
      if (attemptedFilter !== 'all') params.append('attempted', attemptedFilter);
      if (isAdmin && showHidden) params.append('hidden', 'true');

      const res = await fetch(`/api/tests?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to load tests');
      const data = await res.json();
      setTests(data.tests || []);
      setPagination(data.pagination || { page: 1, limit: 24, total: 0, totalPages: 0 });
      setQueryTime(data.queryTimeMs);
    } catch (err) {
      console.error('Error fetching tests:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTests();
  }, [
    currentPage,
    debouncedSearch,
    selectedCategory,
    selectedType,
    selectedSubject,
    selectedLanguage,
    attemptedFilter,
    showHidden,
    sortBy,
  ]);

  const handleVisibilityToggle = async (testId, makeHidden) => {
    try {
      const res = await fetch(`/api/tests/${testId}/visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isHidden: makeHidden }),
      });
      if (!res.ok) throw new Error('Failed to update visibility');
      // Refresh list
      fetchTests();
    } catch (err) {
      alert(err.message || 'Error updating test visibility');
    }
  };

  return (
    <div style={styles.container}>
      {/* Top Banner & Search */}
      <div style={styles.topSection}>
        <div style={styles.searchRow}>
          <div style={styles.searchWrapper}>
            <i className="fa-solid fa-magnifying-glass" style={styles.searchIcon}></i>
            <input
              type="text"
              placeholder="Search by title, exam, or topic (e.g. CGL Tier-2, Algebra, Cloze Test)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={styles.searchInput}
            />
            {search && (
              <button onClick={() => setSearch('')} style={styles.searchClearBtn}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            )}
          </div>

          <div style={styles.sortWrapper}>
            <span style={styles.sortLabel}>Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => handleFilterChange(setSortBy, e.target.value)}
              style={styles.select}
            >
              <option value="newest">Newest First</option>
              <option value="title">Title (A to Z)</option>
              <option value="most_questions">Most Questions</option>
            </select>
          </div>
        </div>

        {/* Filters Grid */}
        <div style={styles.filtersGrid}>
          {/* Category */}
          <div style={styles.filterBox}>
            <label style={styles.filterLabel}>Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => handleFilterChange(setSelectedCategory, e.target.value)}
              style={styles.select}
            >
              <option value="">All Categories</option>
              {filterMeta.categories.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.category} ({c.count})
                </option>
              ))}
            </select>
          </div>

          {/* Test Type */}
          <div style={styles.filterBox}>
            <label style={styles.filterLabel}>Test Type</label>
            <select
              value={selectedType}
              onChange={(e) => handleFilterChange(setSelectedType, e.target.value)}
              style={styles.select}
            >
              <option value="">All Types</option>
              {filterMeta.testTypes.map((t) => (
                <option key={t.test_type} value={t.test_type}>
                  {t.test_type.replace('_', ' ')} ({t.count})
                </option>
              ))}
            </select>
          </div>

          {/* Subject */}
          <div style={styles.filterBox}>
            <label style={styles.filterLabel}>Subject</label>
            <select
              value={selectedSubject}
              onChange={(e) => handleFilterChange(setSelectedSubject, e.target.value)}
              style={styles.select}
            >
              <option value="">All Subjects</option>
              {filterMeta.subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Language */}
          <div style={styles.filterBox}>
            <label style={styles.filterLabel}>Language</label>
            <select
              value={selectedLanguage}
              onChange={(e) => handleFilterChange(setSelectedLanguage, e.target.value)}
              style={styles.select}
            >
              <option value="">All Languages</option>
              <option value="bilingual">Bilingual (English & Hindi)</option>
              <option value="en">English Only</option>
              <option value="hi">Hindi Only</option>
            </select>
          </div>

          {/* Attempt Status */}
          <div style={styles.filterBox}>
            <label style={styles.filterLabel}>My Progress</label>
            <select
              value={attemptedFilter}
              onChange={(e) => handleFilterChange(setAttemptedFilter, e.target.value)}
              style={styles.select}
            >
              <option value="all">All Tests</option>
              <option value="false">Not Attempted Yet</option>
              <option value="true">Attempted Only</option>
            </select>
          </div>
        </div>

        {/* Admin Controls & Result Summary */}
        <div style={styles.summaryBar}>
          <div style={styles.countInfo}>
            <span>
              Showing <strong>{tests.length}</strong> of <strong>{pagination.total}</strong> mock tests
            </span>
            {queryTime !== null && (
              <span style={styles.speedPill}>
                <i className="fa-solid fa-bolt" style={{ marginRight: '4px', color: '#eab308' }}></i>
                {queryTime} ms
              </span>
            )}
          </div>

          {isAdmin && (
            <label style={styles.adminToggle}>
              <input
                type="checkbox"
                checked={showHidden}
                onChange={(e) => handleFilterChange(setShowHidden, e.target.checked)}
                style={{ cursor: 'pointer' }}
              />
              <span style={{ fontSize: '0.85rem', color: showHidden ? '#b91c1c' : '#4b5563', fontWeight: '500' }}>
                <i className="fa-solid fa-eye-slash" style={{ marginRight: '6px' }}></i>
                Show Hidden Tests Only ({showHidden ? 'Active' : 'Off'})
              </span>
            </label>
          )}
        </div>
      </div>

      {/* Tests Grid */}
      {loading ? (
        <div style={styles.loaderBox}>
          <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '32px', color: '#2563eb' }}></i>
          <p style={{ marginTop: '0.75rem', color: '#6b7280' }}>Loading test library...</p>
        </div>
      ) : tests.length === 0 ? (
        <div style={styles.emptyBox}>
          <i className="fa-regular fa-folder-open" style={{ fontSize: '40px', color: '#9ca3af', marginBottom: '1rem' }}></i>
          <h3 style={{ margin: '0 0 0.5rem 0', color: '#374151' }}>No Mock Tests Found</h3>
          <p style={{ color: '#6b7280', fontSize: '0.9rem', maxWidth: '400px', margin: '0 auto' }}>
            No tests matched your current filter criteria. Try resetting filters or clearing the search query.
          </p>
          {(selectedCategory || selectedType || selectedSubject || selectedLanguage || attemptedFilter !== 'all' || search) && (
            <button
              onClick={() => {
                setSearch('');
                setSelectedCategory('');
                setSelectedType('');
                setSelectedSubject('');
                setSelectedLanguage('');
                setAttemptedFilter('all');
                setShowHidden(false);
              }}
              style={styles.resetBtn}
            >
              Reset All Filters
            </button>
          )}
        </div>
      ) : (
        <div style={styles.grid}>
          {tests.map((test) => (
            <TestCard
              key={test.id}
              test={test}
              isAdmin={isAdmin}
              onVisibilityToggle={handleVisibilityToggle}
              onStartTest={onStartTest}
            />
          ))}
        </div>
      )}

      {/* Pagination Bar */}
      {pagination.totalPages > 1 && (
        <div style={styles.paginationRow}>
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            style={{ ...styles.pageBtn, opacity: currentPage === 1 ? 0.5 : 1 }}
          >
            <i className="fa-solid fa-chevron-left" style={{ marginRight: '4px' }}></i>
            Previous
          </button>

          <span style={styles.pageIndicator}>
            Page <strong>{currentPage}</strong> of <strong>{pagination.totalPages}</strong>
          </span>

          <button
            onClick={() => setCurrentPage((p) => Math.min(pagination.totalPages, p + 1))}
            disabled={currentPage === pagination.totalPages}
            style={{ ...styles.pageBtn, opacity: currentPage === pagination.totalPages ? 0.5 : 1 }}
          >
            Next
            <i className="fa-solid fa-chevron-right" style={{ marginLeft: '4px' }}></i>
          </button>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1280px',
    margin: '0 auto',
    padding: '1.5rem 1rem',
    width: '100%',
    boxSizing: 'border-box',
  },
  topSection: {
    backgroundColor: '#ffffff',
    padding: '1.25rem',
    borderRadius: '10px',
    border: '1px solid #e5e7eb',
    boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05)',
    marginBottom: '1.5rem',
  },
  searchRow: {
    display: 'flex',
    gap: '1rem',
    marginBottom: '1rem',
    flexWrap: 'wrap',
  },
  searchWrapper: {
    position: 'relative',
    flex: 1,
    minWidth: '280px',
    display: 'flex',
    alignItems: 'center',
  },
  searchIcon: {
    position: 'absolute',
    left: '12px',
    color: '#9ca3af',
  },
  searchInput: {
    width: '100%',
    padding: '0.625rem 2.25rem 0.625rem 2.25rem',
    fontSize: '0.95rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    outline: 'none',
    boxSizing: 'border-box',
  },
  searchClearBtn: {
    position: 'absolute',
    right: '10px',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: '#9ca3af',
    padding: '4px',
  },
  sortWrapper: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  sortLabel: {
    fontSize: '0.85rem',
    color: '#4b5563',
    fontWeight: '500',
  },
  filtersGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '0.75rem',
    paddingTop: '0.75rem',
    borderTop: '1px solid #f3f4f6',
  },
  filterBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  filterLabel: {
    fontSize: '0.75rem',
    fontWeight: '600',
    color: '#6b7280',
    textTransform: 'uppercase',
  },
  select: {
    padding: '0.5rem 0.65rem',
    fontSize: '0.875rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    backgroundColor: '#ffffff',
    outline: 'none',
    color: '#1f2937',
    cursor: 'pointer',
  },
  summaryBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: '1rem',
    paddingTop: '0.75rem',
    borderTop: '1px solid #f3f4f6',
    flexWrap: 'wrap',
    gap: '0.75rem',
  },
  countInfo: {
    fontSize: '0.875rem',
    color: '#4b5563',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  speedPill: {
    backgroundColor: '#f3f4f6',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontFamily: 'monospace',
    color: '#374151',
  },
  adminToggle: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    cursor: 'pointer',
    backgroundColor: '#fef2f2',
    padding: '0.35rem 0.65rem',
    borderRadius: '6px',
    border: '1px solid #fecaca',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: '1.25rem',
  },
  loaderBox: {
    textAlign: 'center',
    padding: '4rem 1rem',
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    border: '1px solid #e5e7eb',
  },
  emptyBox: {
    textAlign: 'center',
    padding: '4rem 1rem',
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    border: '1px solid #e5e7eb',
  },
  resetBtn: {
    marginTop: '1rem',
    backgroundColor: '#f3f4f6',
    color: '#374151',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    padding: '0.5rem 1rem',
    fontSize: '0.85rem',
    cursor: 'pointer',
  },
  paginationRow: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '1rem',
    marginTop: '2rem',
    padding: '1rem 0',
  },
  pageBtn: {
    backgroundColor: '#ffffff',
    color: '#374151',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    padding: '0.5rem 0.875rem',
    fontSize: '0.875rem',
    fontWeight: '500',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  pageIndicator: {
    fontSize: '0.9rem',
    color: '#4b5563',
  },
};
