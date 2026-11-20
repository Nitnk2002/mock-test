import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

export default function Navbar({
  breadcrumbs = [],
  onNavigateBreadcrumb,
  searchQuery,
  onSearchChange,
  showSearch = true,
  currentView,
  onNavigateView,
}) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Close dropdown on click outside or Escape
  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(e) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleMenuClick = (viewName) => {
    setMenuOpen(false);
    if (onNavigateView) onNavigateView(viewName);
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <header style={styles.header}>
      <div style={styles.container}>
        {/* Left Section: Brand & Breadcrumbs */}
        <div style={styles.leftSection}>
          <div
            id="nav-brand-logo"
            style={styles.brand}
            onClick={() => onNavigateBreadcrumb && onNavigateBreadcrumb('home')}
            title="Go to Home"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && onNavigateBreadcrumb && onNavigateBreadcrumb('home')}
          >
            <div style={styles.logoBadge}>
              <i className="fa-solid fa-graduation-cap" style={{ fontSize: '18px', color: '#ffffff' }}></i>
            </div>
            <div style={styles.brandText}>
              <span style={styles.brandTitle}>SSC Portal</span>
            </div>
          </div>

          {/* Breadcrumbs */}
          {breadcrumbs.length > 0 && (
            <nav aria-label="Breadcrumb" style={styles.breadcrumbNav}>
              <i className="fa-solid fa-chevron-right" style={styles.breadcrumbChevron}></i>
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={idx}>
                    {idx > 0 && <i className="fa-solid fa-chevron-right" style={styles.breadcrumbChevron}></i>}
                    {isLast ? (
                      <span style={styles.breadcrumbActive} aria-current="page">
                        {crumb.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigateBreadcrumb && onNavigateBreadcrumb(crumb.target, crumb.payload)}
                        style={styles.breadcrumbLink}
                      >
                        {crumb.label}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </nav>
          )}
        </div>

        {/* Center Section: Global Search */}
        {showSearch && (
          <div style={styles.centerSection} className="nav-center-search">
            <div style={styles.searchWrapper}>
              <i className="fa-solid fa-magnifying-glass" style={styles.searchIcon}></i>
              <input
                id="global-search-input"
                type="text"
                value={searchQuery || ''}
                onChange={(e) => onSearchChange && onSearchChange(e.target.value)}
                placeholder="Search by test name, subject, or original title..."
                style={styles.searchInput}
                aria-label="Global test search"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange && onSearchChange('')}
                  style={styles.searchClearBtn}
                  title="Clear search"
                  aria-label="Clear search"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Right Section: Theme Toggle & User Menu */}
        <div style={styles.rightSection}>
          {/* Theme Toggle Button */}
          <button
            id="theme-toggle-btn"
            type="button"
            onClick={toggleTheme}
            style={styles.themeToggleBtn}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? (
              <i className="fa-solid fa-sun" style={{ color: '#fbbf24', fontSize: '16px' }}></i>
            ) : (
              <i className="fa-solid fa-moon" style={{ color: '#64748b', fontSize: '16px' }}></i>
            )}
          </button>

          {/* User Profile Menu */}
          {user && (
            <div style={styles.userMenuContainer} ref={menuRef}>
              <button
                id="user-menu-btn"
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                style={styles.userMenuBtn}
                aria-expanded={menuOpen}
                aria-haspopup="true"
                aria-label="Open user account menu"
              >
                <div style={styles.avatar}>
                  {getInitials(user.displayName || user.username)}
                </div>
                <div style={styles.userNameBlock}>
                  <span style={styles.userDisplayName}>{user.displayName || user.username}</span>
                  {user.role === 'admin' && <span style={styles.roleBadge}>Admin</span>}
                </div>
                <i
                  className={`fa-solid fa-chevron-${menuOpen ? 'up' : 'down'}`}
                  style={styles.dropdownChevron}
                ></i>
              </button>

              {/* Dropdown Menu Modal/Popover */}
              {menuOpen && (
                <div style={styles.dropdownMenu} role="menu">
                  <div style={styles.dropdownHeader}>
                    <div style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '14px' }}>
                      {user.displayName || user.username}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      @{user.username} • {user.role === 'admin' ? 'Administrator' : 'Candidate'}
                    </div>
                  </div>

                  <div style={styles.dropdownDivider} />

                  <button
                    id="menu-item-home"
                    type="button"
                    onClick={() => handleMenuClick('home')}
                    style={styles.dropdownItem}
                    role="menuitem"
                  >
                    <i className="fa-solid fa-house" style={styles.menuIcon}></i>
                    <span>Test Portal</span>
                  </button>

                  <button
                    id="menu-item-history"
                    type="button"
                    onClick={() => handleMenuClick('history')}
                    style={styles.dropdownItem}
                    role="menuitem"
                  >
                    <i className="fa-solid fa-clock-rotate-left" style={styles.menuIcon}></i>
                    <span>My Attempts History</span>
                  </button>

                  <button
                    id="menu-item-bookmarks"
                    type="button"
                    onClick={() => handleMenuClick('bookmarks')}
                    style={styles.dropdownItem}
                    role="menuitem"
                  >
                    <i className="fa-solid fa-bookmark" style={styles.menuIcon}></i>
                    <span>Question Bookmarks</span>
                  </button>

                  <button
                    id="menu-item-analytics"
                    type="button"
                    onClick={() => handleMenuClick('analytics')}
                    style={styles.dropdownItem}
                    role="menuitem"
                  >
                    <i className="fa-solid fa-chart-line" style={styles.menuIcon}></i>
                    <span>Performance Analytics</span>
                  </button>

                  <button
                    id="menu-item-password"
                    type="button"
                    onClick={() => handleMenuClick('change_password')}
                    style={styles.dropdownItem}
                    role="menuitem"
                  >
                    <i className="fa-solid fa-key" style={styles.menuIcon}></i>
                    <span>Change Password</span>
                  </button>

                  {user.role === 'admin' && (
                    <>
                      <div style={styles.dropdownDivider} />
                      <div style={styles.adminSectionLabel}>Admin Intelligence</div>

                      <button
                        id="menu-item-admin-dash"
                        type="button"
                        onClick={() => handleMenuClick('admin_dashboard')}
                        style={styles.dropdownItem}
                        role="menuitem"
                      >
                        <i className="fa-solid fa-chart-pie" style={{ ...styles.menuIcon, color: '#f59e0b' }}></i>
                        <span>Intelligence Dashboard</span>
                      </button>

                      <button
                        id="menu-item-admin-users"
                        type="button"
                        onClick={() => handleMenuClick('admin_users')}
                        style={styles.dropdownItem}
                        role="menuitem"
                      >
                        <i className="fa-solid fa-users-gear" style={{ ...styles.menuIcon, color: '#f59e0b' }}></i>
                        <span>User Management</span>
                      </button>

                      <button
                        id="menu-item-admin-sectional"
                        type="button"
                        onClick={() => handleMenuClick('admin_sectional')}
                        style={styles.dropdownItem}
                        role="menuitem"
                      >
                        <i className="fa-solid fa-stopwatch-20" style={{ ...styles.menuIcon, color: '#f59e0b' }}></i>
                        <span>Sectional Timing Admin</span>
                      </button>
                    </>
                  )}

                  <div style={styles.dropdownDivider} />

                  <button
                    id="menu-item-logout"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                    }}
                    style={{ ...styles.dropdownItem, color: 'var(--danger-text)' }}
                    role="menuitem"
                  >
                    <i className="fa-solid fa-right-from-bracket" style={{ ...styles.menuIcon, color: 'var(--danger)' }}></i>
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

const styles = {
  header: {
    backgroundColor: 'var(--bg-surface)',
    borderBottom: '1px solid var(--border-color)',
    position: 'sticky',
    top: 0,
    zIndex: 100,
    boxShadow: 'var(--shadow-sm)',
    transition: 'background-color 0.2s ease, border-color 0.2s ease',
  },
  container: {
    maxWidth: '1440px',
    margin: '0 auto',
    padding: '0 24px',
    height: '68px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
  },
  leftSection: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexShrink: 0,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    cursor: 'pointer',
    userSelect: 'none',
  },
  logoBadge: {
    width: '36px',
    height: '36px',
    borderRadius: '10px',
    backgroundColor: 'var(--accent)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 4px rgba(79, 70, 229, 0.3)',
  },
  brandText: {
    display: 'flex',
    flexDirection: 'column',
  },
  brandTitle: {
    fontSize: '18px',
    fontWeight: 700,
    color: 'var(--text-main)',
    letterSpacing: '-0.02em',
  },
  breadcrumbNav: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    color: 'var(--text-muted)',
    marginLeft: '6px',
  },
  breadcrumbChevron: {
    fontSize: '10px',
    color: 'var(--text-subtle)',
  },
  breadcrumbLink: {
    background: 'none',
    border: 'none',
    padding: 0,
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 500,
    transition: 'color 0.15s ease',
  },
  breadcrumbActive: {
    fontWeight: 600,
    color: 'var(--text-main)',
  },
  centerSection: {
    flex: 1,
    maxWidth: '480px',
    minWidth: '220px',
  },
  searchWrapper: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    width: '100%',
  },
  searchIcon: {
    position: 'absolute',
    left: '14px',
    color: 'var(--text-subtle)',
    fontSize: '14px',
    pointerEvents: 'none',
  },
  searchInput: {
    width: '100%',
    padding: '9px 36px 9px 38px',
    borderRadius: 'var(--radius-full)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-main)',
    fontSize: '13.5px',
    outline: 'none',
    transition: 'all 0.2s ease',
  },
  searchClearBtn: {
    position: 'absolute',
    right: '12px',
    background: 'none',
    border: 'none',
    color: 'var(--text-subtle)',
    cursor: 'pointer',
    padding: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightSection: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexShrink: 0,
  },
  themeToggleBtn: {
    width: '40px',
    height: '40px',
    borderRadius: 'var(--radius-full)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-subtle)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.15s ease',
  },
  userMenuContainer: {
    position: 'relative',
  },
  userMenuBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '6px 12px 6px 6px',
    borderRadius: 'var(--radius-full)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-surface)',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  avatar: {
    width: '32px',
    height: '32px',
    borderRadius: 'var(--radius-full)',
    backgroundColor: 'var(--accent-subtle)',
    color: 'var(--accent-text)',
    fontSize: '12.5px',
    fontWeight: 700,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userNameBlock: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    textAlign: 'left',
  },
  userDisplayName: {
    fontSize: '13px',
    fontWeight: 600,
    color: 'var(--text-main)',
    maxWidth: '120px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  roleBadge: {
    fontSize: '10px',
    fontWeight: 700,
    textTransform: 'uppercase',
    color: '#d97706',
    letterSpacing: '0.04em',
  },
  dropdownChevron: {
    fontSize: '11px',
    color: 'var(--text-subtle)',
    marginLeft: '2px',
  },
  dropdownMenu: {
    position: 'absolute',
    top: 'calc(100% + 8px)',
    right: 0,
    width: '240px',
    backgroundColor: 'var(--bg-surface-elevated)',
    borderRadius: 'var(--radius-md)',
    boxShadow: 'var(--shadow-lg)',
    border: '1px solid var(--border-color)',
    padding: '8px',
    zIndex: 200,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  dropdownHeader: {
    padding: '10px 12px',
  },
  dropdownDivider: {
    height: '1px',
    backgroundColor: 'var(--border-color)',
    margin: '4px 0',
  },
  adminSectionLabel: {
    fontSize: '11px',
    fontWeight: 700,
    textTransform: 'uppercase',
    color: 'var(--text-subtle)',
    padding: '6px 12px 2px',
    letterSpacing: '0.05em',
  },
  dropdownItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '9px 12px',
    borderRadius: 'var(--radius-sm)',
    border: 'none',
    backgroundColor: 'transparent',
    color: 'var(--text-main)',
    fontSize: '13px',
    fontWeight: 500,
    textAlign: 'left',
    cursor: 'pointer',
    width: '100%',
    transition: 'background-color 0.15s ease',
  },
  menuIcon: {
    fontSize: '14px',
    width: '18px',
    color: 'var(--text-muted)',
    textAlign: 'center',
  },
};
