import React, { useEffect, useState } from 'react';

export default function CategoryPage({
  categoryName,
  onSelectGroup,
  showError,
}) {
  const [structure, setStructure] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchStructure();
  }, [categoryName]);

  const fetchStructure = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/tests/category-structure?category=${encodeURIComponent(categoryName)}`);
      if (!res.ok) throw new Error('Failed to load category groups');
      const data = await res.json();
      setStructure(data);
    } catch (err) {
      if (showError) showError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const TYPE_ICONS = {
    full: 'fa-layer-group',
    previous_year: 'fa-calendar-days',
    subject: 'fa-puzzle-piece',
    topic: 'fa-tags',
    current_affairs: 'fa-newspaper',
  };

  const SUBJECT_ICONS = {
    'Quantitative Aptitude': 'fa-calculator',
    'Reasoning': 'fa-brain',
    'English': 'fa-spell-check',
    'General Awareness': 'fa-earth-americas',
    'Computer Knowledge': 'fa-laptop-code',
    'Mixed Subjects': 'fa-list-check',
  };

  return (
    <div style={styles.container}>
      {/* Category Hero / Header */}
      <div style={styles.heroSection}>
        <h1 style={styles.heroTitle}>{categoryName}</h1>
        <p style={styles.heroSubtitle}>
          Choose a section or test group below to browse available practice sets
        </p>
      </div>

      {loading ? (
        <div style={styles.grid}>
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} style={styles.skeletonGroupCard} className="skeleton" />
          ))}
        </div>
      ) : !structure ? (
        <div style={styles.emptyState}>
          <p>Unable to load category details.</p>
        </div>
      ) : (
        <div style={styles.contentWrap}>
          {/* Main Types Groups (Full Mocks, Previous Year Papers, etc.) */}
          {structure.types && structure.types.length > 0 && (
            <div style={styles.groupSection}>
              <h2 style={styles.sectionHeading}>Test Formats & Groups</h2>
              <div style={styles.grid}>
                {structure.types.map((grp) => {
                  const icon = TYPE_ICONS[grp.type] || 'fa-folder';
                  const pct = grp.totalTests > 0 ? Math.round((grp.attemptedCount / grp.totalTests) * 100) : 0;
                  return (
                    <div
                      key={grp.type}
                      style={styles.groupCard}
                      className="card-hover"
                      onClick={() => onSelectGroup && onSelectGroup({ type: grp.type, label: grp.label })}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && onSelectGroup && onSelectGroup({ type: grp.type, label: grp.label })}
                    >
                      <div style={styles.cardHeader}>
                        <div style={styles.iconCircle}>
                          <i className={`fa-solid ${icon}`} style={{ fontSize: '20px', color: 'var(--accent)' }}></i>
                        </div>
                        <span style={styles.countBadge}>{grp.totalTests} Tests</span>
                      </div>

                      <div style={styles.cardBody}>
                        <h3 style={styles.cardTitle}>{grp.label}</h3>
                        <div style={styles.progressRow}>
                          <span style={styles.progressLabel}>Attempted</span>
                          <span style={styles.progressValue}>
                            {grp.attemptedCount} / {grp.totalTests} ({pct}%)
                          </span>
                        </div>
                        <div style={styles.progressTrack}>
                          <div style={{ ...styles.progressFill, width: `${pct}%` }} />
                        </div>
                      </div>

                      <div style={styles.cardFooter}>
                        <span style={styles.openLink}>
                          View Tests <i className="fa-solid fa-arrow-right" style={{ marginLeft: '6px', fontSize: '11px' }}></i>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* If Subject Practice: Display Subject Groups */}
          {structure.subjects && structure.subjects.length > 0 && (
            <div style={{ ...styles.groupSection, marginTop: '36px' }}>
              <h2 style={styles.sectionHeading}>Browse by Subject</h2>
              <div style={styles.grid}>
                {structure.subjects.map((subj) => {
                  const icon = SUBJECT_ICONS[subj.name] || 'fa-book';
                  const pct = subj.totalTests > 0 ? Math.round((subj.attemptedCount / subj.totalTests) * 100) : 0;
                  return (
                    <div
                      key={subj.name}
                      style={styles.groupCard}
                      className="card-hover"
                      onClick={() => onSelectGroup && onSelectGroup({ subject: subj.name, label: subj.name })}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && onSelectGroup && onSelectGroup({ subject: subj.name, label: subj.name })}
                    >
                      <div style={styles.cardHeader}>
                        <div style={styles.iconCircle}>
                          <i className={`fa-solid ${icon}`} style={{ fontSize: '20px', color: 'var(--accent)' }}></i>
                        </div>
                        <span style={styles.countBadge}>{subj.totalTests} Tests</span>
                      </div>

                      <div style={styles.cardBody}>
                        <h3 style={styles.cardTitle}>{subj.name}</h3>
                        <div style={styles.progressRow}>
                          <span style={styles.progressLabel}>Attempted</span>
                          <span style={styles.progressValue}>
                            {subj.attemptedCount} / {subj.totalTests} ({pct}%)
                          </span>
                        </div>
                        <div style={styles.progressTrack}>
                          <div style={{ ...styles.progressFill, width: `${pct}%` }} />
                        </div>
                      </div>

                      <div style={styles.cardFooter}>
                        <span style={styles.openLink}>
                          Explore Subject <i className="fa-solid fa-arrow-right" style={{ marginLeft: '6px', fontSize: '11px' }}></i>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1440px',
    margin: '0 auto',
    padding: '32px 24px 64px',
    width: '100%',
  },
  heroSection: {
    marginBottom: '32px',
  },
  heroTitle: {
    margin: '0 0 6px 0',
    fontSize: '26px',
    fontWeight: 800,
    color: 'var(--text-main)',
    letterSpacing: '-0.02em',
  },
  heroSubtitle: {
    margin: 0,
    fontSize: '14.5px',
    color: 'var(--text-muted)',
  },
  contentWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  groupSection: {
    marginBottom: '16px',
  },
  sectionHeading: {
    margin: '0 0 16px 0',
    fontSize: '18px',
    fontWeight: 700,
    color: 'var(--text-main)',
    letterSpacing: '-0.01em',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '20px',
  },
  groupCard: {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-lg)',
    padding: '22px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    minHeight: '190px',
    cursor: 'pointer',
    userSelect: 'none',
    boxShadow: 'var(--shadow-sm)',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '14px',
  },
  iconCircle: {
    width: '42px',
    height: '42px',
    borderRadius: '12px',
    backgroundColor: 'var(--accent-subtle)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadge: {
    fontSize: '12px',
    fontWeight: 600,
    color: 'var(--text-muted)',
    backgroundColor: 'var(--bg-subtle)',
    padding: '4px 10px',
    borderRadius: 'var(--radius-full)',
  },
  cardBody: {
    flex: 1,
    marginBottom: '16px',
  },
  cardTitle: {
    margin: '0 0 12px 0',
    fontSize: '17px',
    fontWeight: 700,
    color: 'var(--text-main)',
  },
  progressRow: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '11.5px',
    marginBottom: '6px',
  },
  progressLabel: {
    color: 'var(--text-muted)',
  },
  progressValue: {
    color: 'var(--text-main)',
    fontWeight: 600,
  },
  progressTrack: {
    width: '100%',
    height: '5px',
    backgroundColor: 'var(--bg-subtle)',
    borderRadius: 'var(--radius-full)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: 'var(--accent)',
    borderRadius: 'var(--radius-full)',
    transition: 'width 0.3s ease',
  },
  cardFooter: {
    borderTop: '1px solid var(--border-subtle)',
    paddingTop: '12px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  openLink: {
    fontSize: '12.5px',
    fontWeight: 600,
    color: 'var(--accent)',
    display: 'inline-flex',
    alignItems: 'center',
  },
  skeletonGroupCard: {
    height: '190px',
    borderRadius: 'var(--radius-lg)',
  },
  emptyState: {
    padding: '48px 24px',
    textAlign: 'center',
    backgroundColor: 'var(--bg-surface)',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-muted)',
  },
};
