import React, { useEffect } from 'react';

export default function Toast({ message, type = 'error', onClose, duration = 5000 }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => {
      if (onClose) onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [message, duration, onClose]);

  if (!message) return null;

  const isError = type === 'error';
  const isSuccess = type === 'success';

  const bgColor = isError ? '#fef2f2' : isSuccess ? '#f0fdf4' : '#eff6ff';
  const borderColor = isError ? '#f87171' : isSuccess ? '#4ade80' : '#60a5fa';
  const textColor = isError ? '#991b1b' : isSuccess ? '#166534' : '#1e40af';
  const icon = isError ? 'fa-circle-exclamation' : isSuccess ? 'fa-circle-check' : 'fa-circle-info';

  return (
    <div style={styles.container}>
      <div style={{ ...styles.toast, backgroundColor: bgColor, borderColor, color: textColor }}>
        <i className={`fa-solid ${icon}`} style={{ fontSize: '18px', marginRight: '10px' }}></i>
        <span style={styles.text}>{message}</span>
        <button onClick={onClose} style={styles.closeBtn}>
          <i className="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
  );
}

const styles = {
  container: {
    position: 'fixed',
    bottom: '24px',
    right: '24px',
    zIndex: 9999,
    maxWidth: '420px',
    animation: 'slideUp 0.25s ease-out',
  },
  toast: {
    display: 'flex',
    alignItems: 'center',
    padding: '0.85rem 1.15rem',
    borderRadius: '8px',
    border: '1px solid',
    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)',
    fontSize: '0.9rem',
    fontWeight: '500',
    lineHeight: '1.4',
  },
  text: {
    flex: 1,
    wordBreak: 'break-word',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: 'inherit',
    marginLeft: '12px',
    cursor: 'pointer',
    padding: '4px',
    fontSize: '14px',
    opacity: 0.7,
  },
};
