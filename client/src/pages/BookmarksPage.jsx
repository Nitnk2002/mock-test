import React, { useState, useEffect } from 'react';
import { sanitizeHtml } from '../utils/sanitizeHtml';

export default function BookmarksPage({ onBackToLibrary, onSelectTest }) {
  const [bookmarks, setBookmarks] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeLang, setActiveLang] = useState('en');

  const fetchBookmarks = async (page = 1) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/bookmarks/questions?page=${page}&limit=10`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to load bookmarks');
      }
      const data = await res.json();
      setBookmarks(data.bookmarks || []);
      setPagination(data.pagination || { page: 1, limit: 10, total: 0, totalPages: 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBookmarks(pagination.page);
  }, [pagination.page]);

  // Typeset MathJax
  useEffect(() => {
    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise().catch(() => {});
    }
  }, [bookmarks, activeLang]);

  const handleRemoveBookmark = async (testId, questionIndex) => {
    try {
      await fetch(`/api/bookmarks/questions/${testId}/${questionIndex}`, {
        method: 'DELETE',
      });
      fetchBookmarks(pagination.page);
    } catch (err) {
      alert(`Failed to remove bookmark: ${err.message}`);
    }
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
          <h2 style={styles.title}>Bookmarked Questions</h2>
          <p style={styles.subtitle}>Saved questions for focused revision with official answer keys and solutions.</p>
        </div>

        <div style={styles.langToggle}>
          <button
            onClick={() => setActiveLang('en')}
            style={activeLang === 'en' ? styles.langBtnActive : styles.langBtn}
          >
            EN
          </button>
          <button
            onClick={() => setActiveLang('hi')}
            style={activeLang === 'hi' ? styles.langBtnActive : styles.langBtn}
          >
            HI
          </button>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div style={styles.loadingBox}>
          <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '28px', color: '#c96442' }}></i>
          <p style={{ marginTop: '0.75rem', color: '#5c5a52' }}>Loading your bookmarked questions...</p>
        </div>
      ) : error ? (
        <div style={styles.errorBox}>
          <p>{error}</p>
          <button onClick={() => fetchBookmarks(1)} style={styles.retryBtn}>Retry</button>
        </div>
      ) : bookmarks.length === 0 ? (
        <div style={styles.emptyBox}>
          <i className="fa-solid fa-bookmark" style={{ fontSize: '40px', color: '#a6a399' }}></i>
          <h3 style={{ margin: '1rem 0 0.5rem 0', color: '#1f1e1d' }}>No Bookmarks Saved Yet</h3>
          <p style={{ color: '#6f6c63', margin: '0 0 1.25rem 0' }}>
            Click the bookmark icon on any question during test review to save it here for revision.
          </p>
          <button onClick={onBackToLibrary} style={styles.browseBtn}>
            Browse Mock Tests
          </button>
        </div>
      ) : (
        <div style={styles.questionsList}>
          {bookmarks.map((q) => {
            const stemHtml = activeLang === 'hi' && q.questionHi ? q.questionHi : q.questionEn;

            return (
              <div key={`${q.testId}_${q.questionIndex}`} style={styles.questionCard}>
                {/* Header */}
                <div style={styles.cardHeader}>
                  <div>
                    <span style={styles.testBadge}>{q.testTitle}</span>
                    <span style={styles.qIndexBadge}>Question {q.questionIndex}</span>
                    <span style={styles.sectionBadge}>{q.sectionName}</span>
                  </div>
                  <button
                    onClick={() => handleRemoveBookmark(q.testId, q.questionIndex)}
                    style={styles.unbookmarkBtn}
                    title="Remove from bookmarks"
                  >
                    <i className="fa-solid fa-bookmark" style={{ color: '#eab308', marginRight: '4px' }}></i>
                    Saved
                  </button>
                </div>

                {/* Stem */}
                <div
                  style={styles.qStem}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(stemHtml) }}
                />

                {/* Options */}
                <div style={styles.optionsList}>
                  {q.options.map((opt) => {
                    const isKey = Number(opt.id) === Number(q.correctOptionId);
                    const optText = activeLang === 'hi' && opt.textHi ? opt.textHi : opt.textEn;

                    return (
                      <div key={opt.id} style={isKey ? styles.optionCorrect : styles.optionNeutral}>
                        <div style={styles.optionPrefix}>
                          {isKey ? <i className="fa-solid fa-check" style={{ color: '#16a34a' }}></i> : opt.id}
                        </div>
                        <div
                          style={{ flex: 1 }}
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(optText) }}
                        />
                        {isKey && <span style={styles.correctKeyTag}>Correct Answer</span>}
                      </div>
                    );
                  })}
                </div>

                {/* Solution */}
                {q.solutionHtml ? (
                  <div style={styles.solutionBox}>
                    <div style={styles.solutionTitle}>
                      <i className="fa-solid fa-lightbulb" style={{ color: '#d97706', marginRight: '6px' }}></i>
                      Solution & Explanation:
                    </div>
                    <div
                      style={{ marginTop: '0.4rem', color: '#78350f', fontSize: '0.9rem', lineHeight: '1.6' }}
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.solutionHtml) }}
                    />
                  </div>
                ) : (
                  <div style={styles.noSolutionBox}>
                    Correct option: <strong>Option {q.correctOptionId}</strong>
                  </div>
                )}
              </div>
            );
          })}

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div style={styles.paginationBar}>
              <button
                onClick={() => setPagination((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
                disabled={pagination.page === 1}
                style={pagination.page === 1 ? styles.pageNavDisabled : styles.pageNav}
              >
                Previous
              </button>
              <span style={styles.pageInfo}>
                Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong>
              </span>
              <button
                onClick={() => setPagination((p) => ({ ...p, page: Math.min(p.totalPages, p.page + 1) }))}
                disabled={pagination.page === pagination.totalPages}
                style={pagination.page === pagination.totalPages ? styles.pageNavDisabled : styles.pageNav}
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
    flexWrap: 'wrap',
    gap: '1rem',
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
  langToggle: {
    display: 'flex',
    border: '1px solid #d6d3c6',
    borderRadius: '6px',
    overflow: 'hidden',
  },
  langBtn: {
    backgroundColor: '#ffffff',
    border: 'none',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#6f6c63',
    cursor: 'pointer',
  },
  langBtnActive: {
    backgroundColor: '#c96442',
    border: 'none',
    padding: '0.4rem 0.75rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#ffffff',
    cursor: 'pointer',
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
    color: '#991b1b',
  },
  retryBtn: {
    marginTop: '0.5rem',
    backgroundColor: '#dc2626',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.4rem 0.8rem',
    cursor: 'pointer',
  },
  emptyBox: {
    textAlign: 'center',
    padding: '3.5rem 1rem',
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e8e6dc',
  },
  browseBtn: {
    backgroundColor: '#c96442',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.6rem 1.25rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  questionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
  },
  questionCard: {
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    border: '1px solid #e8e6dc',
    padding: '1.5rem',
    boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1rem',
    paddingBottom: '0.75rem',
    borderBottom: '1px solid #f0eee6',
    flexWrap: 'wrap',
    gap: '0.5rem',
  },
  testBadge: {
    backgroundColor: '#e0e7ff',
    color: '#3730a3',
    padding: '0.15rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
    marginRight: '8px',
  },
  qIndexBadge: {
    fontWeight: '700',
    color: '#1f1e1d',
    fontSize: '0.95rem',
    marginRight: '8px',
  },
  sectionBadge: {
    backgroundColor: '#f0eee6',
    color: '#5c5a52',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
  },
  unbookmarkBtn: {
    backgroundColor: '#fef9c3',
    border: '1px solid #fde047',
    borderRadius: '6px',
    padding: '0.35rem 0.75rem',
    fontSize: '0.8rem',
    fontWeight: '600',
    color: '#854d0e',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  qStem: {
    fontSize: '1rem',
    lineHeight: '1.6',
    color: '#2b2a27',
    marginBottom: '1rem',
  },
  optionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    marginBottom: '1rem',
  },
  optionNeutral: {
    backgroundColor: '#ffffff',
    border: '1px solid #e8e6dc',
    borderRadius: '8px',
    padding: '0.6rem 0.9rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    fontSize: '0.9rem',
  },
  optionCorrect: {
    backgroundColor: '#f0fdf4',
    border: '2px solid #22c55e',
    borderRadius: '8px',
    padding: '0.6rem 0.9rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    fontSize: '0.9rem',
  },
  optionPrefix: {
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    backgroundColor: '#f0eee6',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: '700',
    fontSize: '0.8rem',
    flexShrink: 0,
  },
  correctKeyTag: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '0.15rem 0.45rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '700',
  },
  solutionBox: {
    backgroundColor: '#fffbeb',
    border: '1px solid #fef3c7',
    borderRadius: '8px',
    padding: '0.9rem 1.1rem',
  },
  solutionTitle: {
    fontSize: '0.9rem',
    fontWeight: '700',
    color: '#92400e',
  },
  noSolutionBox: {
    backgroundColor: '#faf9f5',
    border: '1px solid #e8e6dc',
    borderRadius: '6px',
    padding: '0.6rem 0.9rem',
    fontSize: '0.85rem',
    color: '#6f6c63',
  },
  paginationBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    border: '1px solid #e8e6dc',
  },
  pageNav: {
    backgroundColor: '#ffffff',
    border: '1px solid #d6d3c6',
    borderRadius: '6px',
    padding: '0.4rem 0.85rem',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#3d3b36',
    cursor: 'pointer',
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
  },
  pageInfo: {
    fontSize: '0.85rem',
    color: '#5c5a52',
  },
};
