import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Unhandled Application Error caught by ErrorBoundary:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={styles.container}>
          <div style={styles.card}>
            <div style={styles.iconCircle}>
              <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '32px', color: '#dc2626' }}></i>
            </div>
            <h2 style={styles.title}>Something went wrong</h2>
            <p style={styles.message}>
              An unexpected error occurred while rendering this view. Your progress and saved responses remain safe on the server.
            </p>
            {this.state.error?.message && (
              <div style={styles.errorBox}>
                <code>{this.state.error.message}</code>
              </div>
            )}
            <div style={styles.buttonRow}>
              <button onClick={() => window.location.reload()} style={styles.btnPrimary}>
                <i className="fa-solid fa-arrow-rotate-right" style={{ marginRight: '6px' }}></i>
                Refresh Page
              </button>
              <button onClick={this.handleReset} style={styles.btnSecondary}>
                <i className="fa-solid fa-house" style={{ marginRight: '6px' }}></i>
                Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const styles = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
    padding: '1.5rem',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
    maxWidth: '520px',
    width: '100%',
    padding: '2.5rem',
    textAlign: 'center',
    border: '1px solid #e2e8f0',
  },
  iconCircle: {
    width: '64px',
    height: '64px',
    borderRadius: '50%',
    backgroundColor: '#fee2e2',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 1.5rem auto',
  },
  title: {
    fontSize: '1.5rem',
    fontWeight: '700',
    color: '#0f172a',
    margin: '0 0 0.75rem 0',
  },
  message: {
    fontSize: '0.925rem',
    color: '#64748b',
    lineHeight: '1.5',
    margin: '0 0 1.25rem 0',
  },
  errorBox: {
    backgroundColor: '#f1f5f9',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    fontSize: '0.85rem',
    color: '#334155',
    textAlign: 'left',
    overflowX: 'auto',
    marginBottom: '1.75rem',
    border: '1px solid #cbd5e1',
    wordBreak: 'break-word',
  },
  buttonRow: {
    display: 'flex',
    gap: '0.75rem',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    padding: '0.65rem 1.25rem',
    borderRadius: '6px',
    border: 'none',
    fontWeight: '600',
    fontSize: '0.875rem',
    cursor: 'pointer',
  },
  btnSecondary: {
    backgroundColor: '#ffffff',
    color: '#475569',
    padding: '0.65rem 1.25rem',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontWeight: '600',
    fontSize: '0.875rem',
    cursor: 'pointer',
  },
};
