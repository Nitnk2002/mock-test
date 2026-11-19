import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Please enter both Candidate ID / Username and Password.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <div style={styles.header}>
          <div style={styles.iconCircle}>
            <i className="fa-solid fa-graduation-cap" style={{ fontSize: '28px', color: '#1e40af' }}></i>
          </div>
          <h2 style={styles.title}>SSC CBT Mock Portal</h2>
          <p style={styles.subtitle}>Private Examination & Study Group System</p>
        </div>

        {error && (
          <div style={styles.alert}>
            <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '8px' }}></i>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="login-username">Candidate ID / Username</label>
            <div style={styles.inputWrapper}>
              <i className="fa-regular fa-user" style={styles.inputIcon}></i>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="e.g. admin or student1"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={styles.input}
                disabled={submitting}
                autoFocus
              />
            </div>
          </div>

          <div style={styles.formGroup}>
            <label style={styles.label} htmlFor="login-password">Password</label>
            <div style={styles.inputWrapper}>
              <i className="fa-solid fa-lock" style={styles.inputIcon}></i>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={styles.input}
                disabled={submitting}
              />
            </div>
          </div>

          <button
            type="submit"
            style={{
              ...styles.submitBtn,
              opacity: submitting ? 0.7 : 1,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '8px' }}></i>
                Signing in...
              </>
            ) : (
              <>
                <i className="fa-solid fa-right-to-bracket" style={{ marginRight: '8px' }}></i>
                Sign In
              </>
            )}
          </button>
        </form>

        <div style={styles.footerNote}>
          <p style={{ margin: 0 }}>
            <i className="fa-solid fa-shield-halved" style={{ marginRight: '6px', color: '#6b7280' }}></i>
            Authorized student group access only. Contact your study administrator for credentials.
          </p>
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f3f4f6',
    padding: '1rem',
    boxSizing: 'border-box',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
    width: '100%',
    maxWidth: '420px',
    padding: '2rem',
    border: '1px solid #e5e7eb',
    boxSizing: 'border-box',
  },
  header: {
    textAlign: 'center',
    marginBottom: '1.5rem',
  },
  iconCircle: {
    width: '60px',
    height: '60px',
    borderRadius: '50%',
    backgroundColor: '#dbeafe',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 1rem auto',
  },
  title: {
    fontSize: '1.5rem',
    fontWeight: '700',
    color: '#111827',
    margin: '0 0 0.25rem 0',
  },
  subtitle: {
    fontSize: '0.875rem',
    color: '#6b7280',
    margin: 0,
  },
  alert: {
    backgroundColor: '#fee2e2',
    color: '#991b1b',
    padding: '0.75rem 1rem',
    borderRadius: '6px',
    fontSize: '0.875rem',
    marginBottom: '1.25rem',
    display: 'flex',
    alignItems: 'center',
    lineHeight: 1.4,
    border: '1px solid #fecaca',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.375rem',
  },
  label: {
    fontSize: '0.875rem',
    fontWeight: '600',
    color: '#374151',
  },
  inputWrapper: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
  },
  inputIcon: {
    position: 'absolute',
    left: '12px',
    color: '#9ca3af',
    fontSize: '15px',
  },
  input: {
    width: '100%',
    padding: '0.625rem 0.75rem 0.625rem 2.25rem',
    fontSize: '0.95rem',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.15s ease-in-out',
  },
  submitBtn: {
    backgroundColor: '#1d4ed8',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    padding: '0.75rem 1rem',
    fontSize: '1rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: '0.5rem',
    transition: 'background-color 0.15s ease-in-out',
  },
  footerNote: {
    marginTop: '1.75rem',
    paddingTop: '1rem',
    borderTop: '1px solid #f3f4f6',
    textAlign: 'center',
    fontSize: '0.75rem',
    color: '#6b7280',
    lineHeight: 1.5,
  },
};
