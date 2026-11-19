import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';

export default function AdminUsersPage({ onBack }) {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notification, setNotification] = useState('');

  // New user form state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState('member');
  const [newPassword, setNewPassword] = useState('');
  const [createdUserInfo, setCreatedUserInfo] = useState(null);

  // Reset password state
  const [resettingUser, setResettingUser] = useState(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Inline edit state
  const [editingUserId, setEditingUserId] = useState(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRole, setEditRole] = useState('member');
  const [editIsActive, setEditIsActive] = useState(true);
  const [savingInline, setSavingInline] = useState(false);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/users');
      if (!res.ok) {
        throw new Error('Failed to load users');
      }
      const data = await res.json();
      setUsers(data.users || []);
    } catch (err) {
      setError(err.message || 'Error loading users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setError('');
    setNotification('');

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername,
          displayName: newDisplayName,
          role: newRole,
          password: newPassword || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create user');
      }

      setCreatedUserInfo(data.user);
      setNotification(`User '${data.user.username}' created successfully!`);
      setShowCreateModal(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      fetchUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleActive = async (targetUser) => {
    setError('');
    setNotification('');
    const newStatus = !targetUser.is_active;

    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: newStatus }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update user status');
      }

      setNotification(`Account '${targetUser.username}' is now ${newStatus ? 'Active' : 'Deactivated'}.`);
      fetchUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resettingUser || !resetPasswordVal) return;
    setError('');
    setNotification('');

    try {
      const res = await fetch(`/api/admin/users/${resettingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetPassword: resetPasswordVal }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to reset password');
      }

      setNotification(`Password for '${resettingUser.username}' was reset. User must change it on next login.`);
      setResettingUser(null);
      setResetPasswordVal('');
      fetchUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (targetUser) => {
    if (!window.confirm(`Are you sure you want to permanently delete user '${targetUser.username}'? This cannot be undone.`)) {
      return;
    }

    setError('');
    setNotification('');

    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete user');
      }

      setNotification(`User '${targetUser.username}' deleted.`);
      fetchUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleStartEdit = (u) => {
    setEditingUserId(u.id);
    setEditDisplayName(u.display_name || '');
    setEditRole(u.role || 'member');
    setEditIsActive(Boolean(u.is_active));
  };

  const handleCancelEdit = () => {
    setEditingUserId(null);
  };

  const handleSaveInlineEdit = async (userId) => {
    setError('');
    setNotification('');
    setSavingInline(true);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: editDisplayName,
          role: editRole,
          isActive: editIsActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update user');
      }
      setNotification(`User '${data.user.username}' updated successfully.`);
      setEditingUserId(null);
      fetchUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingInline(false);
    }
  };

  return (
    <div style={styles.container}>
      {/* Top Bar */}
      <div style={styles.header}>
        <div>
          <button onClick={onBack} style={styles.backBtn}>
            <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }}></i>
            Back to Mock Tests
          </button>
          <h2 style={{ margin: '0.5rem 0 0.25rem 0', color: '#111827' }}>
            <i className="fa-solid fa-users-gear" style={{ marginRight: '10px', color: '#2563eb' }}></i>
            User & Study Group Management
          </h2>
          <p style={{ margin: 0, color: '#6b7280', fontSize: '0.9rem' }}>
            Manage candidate accounts, credentials, and access permissions.
          </p>
        </div>

        <button onClick={() => setShowCreateModal(true)} style={styles.createBtn}>
          <i className="fa-solid fa-user-plus" style={{ marginRight: '8px' }}></i>
          Create Candidate Account
        </button>
      </div>

      {/* Notifications / Alerts */}
      {notification && (
        <div style={styles.alertSuccess}>
          <i className="fa-solid fa-circle-check" style={{ marginRight: '8px' }}></i>
          <span>{notification}</span>
        </div>
      )}

      {error && (
        <div style={styles.alertError}>
          <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '8px' }}></i>
          <span>{error}</span>
        </div>
      )}

      {createdUserInfo && (
        <div style={styles.createdBox}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, color: '#166534' }}>
              <i className="fa-solid fa-id-badge" style={{ marginRight: '8px' }}></i>
              New Account Credentials Created
            </h4>
            <button onClick={() => setCreatedUserInfo(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
          <p style={{ margin: '0.5rem 0', fontSize: '0.875rem' }}>
            Please securely share these login credentials with the candidate:
          </p>
          <div style={styles.credRow}>
            <strong>Username:</strong> <code>{createdUserInfo.username}</code>
          </div>
          <div style={styles.credRow}>
            <strong>Temporary Password:</strong> <code>{createdUserInfo.initialPassword}</code>
          </div>
          <small style={{ color: '#15803d' }}>Candidate will be required to change this password upon first sign-in.</small>
        </div>
      )}

      {/* User Table */}
      <div style={styles.tableCard}>
        {loading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#6b7280' }}>
            <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '8px' }}></i>
            Loading user list...
          </div>
        ) : (
          <table style={styles.table}>
            <thead>
              <tr style={styles.thRow}>
                <th style={styles.th}>ID</th>
                <th style={styles.th}>Candidate</th>
                <th style={styles.th}>Username</th>
                <th style={styles.th}>Role</th>
                <th style={styles.th}>Status</th>
                <th style={styles.th}>Password Policy</th>
                <th style={styles.th}>Attempts</th>
                <th style={styles.th}>Last Active</th>
                <th style={styles.th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === currentUser?.id;
                const isEditing = editingUserId === u.id;
                return (
                  <tr key={u.id} style={styles.tr}>
                    <td style={styles.td}>#{u.id}</td>
                    <td style={styles.td}>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editDisplayName}
                          onChange={(e) => setEditDisplayName(e.target.value)}
                          style={styles.inlineInput}
                          placeholder="Display Name (2-40 chars)"
                          autoFocus
                        />
                      ) : (
                        <>
                          <strong>{u.display_name}</strong>
                          {isSelf && <span style={styles.selfBadge}>(You)</span>}
                        </>
                      )}
                    </td>
                    <td style={styles.td}><code>{u.username}</code></td>
                    <td style={styles.td}>
                      {isEditing ? (
                        <select
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value)}
                          style={styles.inlineSelect}
                          disabled={isSelf}
                        >
                          <option value="member">Candidate</option>
                          <option value="admin">Administrator</option>
                        </select>
                      ) : (
                        <span style={u.role === 'admin' ? styles.adminBadge : styles.memberBadge}>
                          {u.role === 'admin' ? 'Administrator' : 'Candidate'}
                        </span>
                      )}
                    </td>
                    <td style={styles.td}>
                      {isEditing ? (
                        <select
                          value={editIsActive ? '1' : '0'}
                          onChange={(e) => setEditIsActive(e.target.value === '1')}
                          style={styles.inlineSelect}
                          disabled={isSelf}
                        >
                          <option value="1">Active</option>
                          <option value="0">Deactivated</option>
                        </select>
                      ) : (
                        <span style={u.is_active ? styles.activeBadge : styles.inactiveBadge}>
                          {u.is_active ? 'Active' : 'Deactivated'}
                        </span>
                      )}
                    </td>
                    <td style={styles.td}>
                      {u.must_change_password ? (
                        <span style={styles.pwPendingBadge}>Pending Change</span>
                      ) : (
                        <span style={styles.pwSetBadge}>Password Set</span>
                      )}
                    </td>
                    <td style={styles.td}>{u.attempt_count || 0}</td>
                    <td style={styles.td}>
                      {u.last_active_at ? new Date(u.last_active_at).toLocaleDateString() : 'Never'}
                    </td>
                    <td style={styles.td}>
                      <div style={styles.actionGroup}>
                        {isEditing ? (
                          <>
                            <button
                              onClick={() => handleSaveInlineEdit(u.id)}
                              style={styles.actionBtnSuccess}
                              title="Save changes"
                              disabled={savingInline}
                            >
                              <i className="fa-solid fa-check"></i>
                            </button>
                            <button
                              onClick={handleCancelEdit}
                              style={styles.actionBtn}
                              title="Cancel editing"
                            >
                              <i className="fa-solid fa-xmark"></i>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => handleStartEdit(u)}
                              style={styles.actionBtn}
                              title="Edit candidate inline"
                            >
                              <i className="fa-solid fa-pen-to-square"></i>
                            </button>
                            {!isSelf && (
                              <button
                                onClick={() => handleToggleActive(u)}
                                style={u.is_active ? styles.actionBtnWarn : styles.actionBtnSuccess}
                                title={u.is_active ? 'Deactivate account' : 'Reactivate account'}
                              >
                                <i className={u.is_active ? "fa-solid fa-user-slash" : "fa-solid fa-user-check"}></i>
                              </button>
                            )}
                            <button
                              onClick={() => {
                                setResettingUser(u);
                                setResetPasswordVal(`${u.username}@123`);
                              }}
                              style={styles.actionBtn}
                              title="Reset Password"
                            >
                              <i className="fa-solid fa-key"></i>
                            </button>
                            {!isSelf && (
                              <button
                                onClick={() => handleDeleteUser(u)}
                                style={styles.actionBtnDanger}
                                title="Delete user account"
                              >
                                <i className="fa-solid fa-trash-can"></i>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal: Create User */}
      {showCreateModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <div style={styles.modalHeader}>
              <h3 style={{ margin: 0, color: '#111827' }}>
                <i className="fa-solid fa-user-plus" style={{ marginRight: '8px', color: '#2563eb' }}></i>
                Create Candidate Account
              </h3>
              <button onClick={() => setShowCreateModal(false)} style={styles.modalCloseBtn}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleCreateUser} style={styles.modalForm}>
              <div>
                <label style={styles.formLabel}>Candidate ID / Username *</label>
                <input
                  type="text"
                  placeholder="e.g. student7"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  style={styles.modalInput}
                  required
                  autoFocus
                />
                <small style={{ color: '#6b7280', fontSize: '0.75rem' }}>Letters, numbers, hyphens, and underscores.</small>
              </div>

              <div>
                <label style={styles.formLabel}>Full Name / Display Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Candidate Seven"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  style={styles.modalInput}
                  required
                />
              </div>

              <div>
                <label style={styles.formLabel}>Account Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  style={styles.modalSelect}
                >
                  <option value="member">Candidate (Member)</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>

              <div>
                <label style={styles.formLabel}>Initial Temporary Password (Optional)</label>
                <input
                  type="text"
                  placeholder="Leave blank for auto-generated '<username>@123'"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  style={styles.modalInput}
                />
                <small style={{ color: '#6b7280', fontSize: '0.75rem' }}>Must be at least 8 characters if provided.</small>
              </div>

              <div style={styles.modalActions}>
                <button type="button" onClick={() => setShowCreateModal(false)} style={styles.modalCancelBtn}>
                  Cancel
                </button>
                <button type="submit" style={styles.modalSubmitBtn}>
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reset Password */}
      {resettingUser && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <div style={styles.modalHeader}>
              <h3 style={{ margin: 0, color: '#111827' }}>
                <i className="fa-solid fa-key" style={{ marginRight: '8px', color: '#d97706' }}></i>
                Reset Password for {resettingUser.username}
              </h3>
              <button onClick={() => setResettingUser(null)} style={styles.modalCloseBtn}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleResetPassword} style={styles.modalForm}>
              <p style={{ margin: '0 0 1rem 0', fontSize: '0.875rem', color: '#4b5563' }}>
                Setting a new temporary password will invalidate all current active sessions for <strong>{resettingUser.username}</strong> and force them to choose a new password upon login.
              </p>

              <div>
                <label style={styles.formLabel}>New Temporary Password *</label>
                <input
                  type="text"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  style={styles.modalInput}
                  required
                />
              </div>

              <div style={styles.modalActions}>
                <button type="button" onClick={() => setResettingUser(null)} style={styles.modalCancelBtn}>
                  Cancel
                </button>
                <button type="submit" style={styles.modalSubmitBtn}>
                  Confirm Password Reset
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '2rem 1rem',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '1.5rem',
    flexWrap: 'wrap',
    gap: '1rem',
  },
  backBtn: {
    background: 'none',
    border: 'none',
    color: '#2563eb',
    fontSize: '0.875rem',
    cursor: 'pointer',
    padding: '0 0 0.25rem 0',
    display: 'inline-flex',
    alignItems: 'center',
    fontWeight: '500',
  },
  createBtn: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.625rem 1rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  alertSuccess: {
    backgroundColor: '#dcfce7',
    color: '#166534',
    padding: '0.75rem 1rem',
    borderRadius: '6px',
    fontSize: '0.875rem',
    marginBottom: '1rem',
    display: 'flex',
    alignItems: 'center',
    border: '1px solid #bbf7d0',
  },
  alertError: {
    backgroundColor: '#fee2e2',
    color: '#991b1b',
    padding: '0.75rem 1rem',
    borderRadius: '6px',
    fontSize: '0.875rem',
    marginBottom: '1rem',
    display: 'flex',
    alignItems: 'center',
    border: '1px solid #fecaca',
  },
  createdBox: {
    backgroundColor: '#f0fdf4',
    border: '1px solid #86efac',
    borderRadius: '8px',
    padding: '1rem 1.25rem',
    marginBottom: '1.5rem',
  },
  credRow: {
    fontFamily: 'monospace',
    fontSize: '0.95rem',
    margin: '0.35rem 0',
  },
  tableCard: {
    backgroundColor: 'var(--bg-surface, #ffffff)',
    borderRadius: '8px',
    border: '1px solid var(--border-color, #e5e7eb)',
    boxShadow: 'var(--shadow-sm, 0 1px 3px 0 rgba(0, 0, 0, 0.05))',
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
    fontSize: '0.875rem',
  },
  thRow: {
    backgroundColor: 'var(--bg-subtle, #f9fafb)',
    borderBottom: '1px solid var(--border-color, #e5e7eb)',
  },
  th: {
    padding: '0.75rem 1rem',
    fontWeight: '600',
    color: 'var(--text-muted, #374151)',
  },
  tr: {
    borderBottom: '1px solid var(--border-color, #f3f4f6)',
  },
  td: {
    padding: '0.75rem 1rem',
    color: 'var(--text-main, #1f2937)',
    verticalAlign: 'middle',
  },
  inlineInput: {
    padding: '0.35rem 0.5rem',
    fontSize: '0.85rem',
    borderRadius: '4px',
    border: '1px solid var(--accent, #4f46e5)',
    backgroundColor: 'var(--bg-surface, #ffffff)',
    color: 'var(--text-main, #0f172a)',
    width: '100%',
    minWidth: '140px',
    boxSizing: 'border-box',
  },
  inlineSelect: {
    padding: '0.35rem 0.5rem',
    fontSize: '0.85rem',
    borderRadius: '4px',
    border: '1px solid var(--accent, #4f46e5)',
    backgroundColor: 'var(--bg-surface, #ffffff)',
    color: 'var(--text-main, #0f172a)',
    boxSizing: 'border-box',
  },
  selfBadge: {
    marginLeft: '6px',
    fontSize: '0.75rem',
    color: '#2563eb',
    fontWeight: '500',
  },
  adminBadge: {
    backgroundColor: '#dbeafe',
    color: '#1e40af',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
  },
  memberBadge: {
    backgroundColor: '#f3f4f6',
    color: '#4b5563',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '500',
  },
  activeBadge: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
  },
  inactiveBadge: {
    backgroundColor: '#fee2e2',
    color: '#b91c1c',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: '600',
  },
  pwPendingBadge: {
    color: '#d97706',
    fontSize: '0.75rem',
    fontWeight: '500',
  },
  pwSetBadge: {
    color: '#16a34a',
    fontSize: '0.75rem',
  },
  actionGroup: {
    display: 'flex',
    gap: '0.35rem',
  },
  actionBtn: {
    backgroundColor: '#f3f4f6',
    color: '#374151',
    border: '1px solid #d1d5db',
    borderRadius: '4px',
    padding: '0.35rem 0.5rem',
    fontSize: '0.8rem',
    cursor: 'pointer',
  },
  actionBtnWarn: {
    backgroundColor: '#fffbeb',
    color: '#d97706',
    border: '1px solid #fde68a',
    borderRadius: '4px',
    padding: '0.35rem 0.5rem',
    fontSize: '0.8rem',
    cursor: 'pointer',
  },
  actionBtnSuccess: {
    backgroundColor: '#f0fdf4',
    color: '#16a34a',
    border: '1px solid #bbf7d0',
    borderRadius: '4px',
    padding: '0.35rem 0.5rem',
    fontSize: '0.8rem',
    cursor: 'pointer',
  },
  actionBtnDanger: {
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    border: '1px solid #fecaca',
    borderRadius: '4px',
    padding: '0.35rem 0.5rem',
    fontSize: '0.8rem',
    cursor: 'pointer',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
    padding: '1rem',
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    width: '100%',
    maxWidth: '460px',
    padding: '1.5rem',
    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
  },
  modalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1rem',
    paddingBottom: '0.75rem',
    borderBottom: '1px solid #e5e7eb',
  },
  modalCloseBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.25rem',
    cursor: 'pointer',
    color: '#9ca3af',
  },
  modalForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.875rem',
  },
  formLabel: {
    display: 'block',
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#374151',
    marginBottom: '0.25rem',
  },
  modalInput: {
    width: '100%',
    padding: '0.55rem 0.75rem',
    fontSize: '0.9rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    outline: 'none',
    boxSizing: 'border-box',
  },
  modalSelect: {
    width: '100%',
    padding: '0.55rem 0.75rem',
    fontSize: '0.9rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    outline: 'none',
    boxSizing: 'border-box',
    backgroundColor: '#ffffff',
  },
  modalActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.5rem',
    marginTop: '0.5rem',
    paddingTop: '0.75rem',
    borderTop: '1px solid #f3f4f6',
  },
  modalCancelBtn: {
    backgroundColor: '#f3f4f6',
    color: '#374151',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    padding: '0.5rem 1rem',
    fontSize: '0.875rem',
    cursor: 'pointer',
  },
  modalSubmitBtn: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.5rem 1rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
};
