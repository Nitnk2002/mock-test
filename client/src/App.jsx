import React, { useState, useEffect } from 'react';

export default function App() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        setHealth(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Health check failed:', err);
        setLoading(false);
      });
  }, []);

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem', maxWidth: '800px', margin: '0 auto' }}>
      <h1><i className="fa-solid fa-graduation-cap" style={{ marginRight: '10px', color: '#2563eb' }}></i>SSC Mock Test Platform</h1>
      <p style={{ color: '#4b5563' }}>Private self-hosted preparation platform.</p>

      <div style={{ marginTop: '2rem', padding: '1rem', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#f9fafb' }}>
        <h3>System Status</h3>
        {loading ? (
          <p>Checking server health...</p>
        ) : health ? (
          <div>
            <p><strong>Status:</strong> <span style={{ color: '#16a34a' }}>✅ {health.status}</span></p>
            <p><strong>Timestamp:</strong> {health.timestamp}</p>
          </div>
        ) : (
          <p style={{ color: '#dc2626' }}>❌ Unable to connect to server API</p>
        )}
      </div>

      <div style={{ marginTop: '2rem', padding: '1rem', border: '1px solid #e5e7eb', borderRadius: '8px' }}>
        <h3>Self-Hosted Assets Verification</h3>
        <p><i className="fa-solid fa-check-circle" style={{ color: '#16a34a', marginRight: '8px' }}></i>Font Awesome 6 is rendering locally.</p>
        <p>MathJax rendered equation: <span id="math-sample">{"$$x = {-b \\pm \\sqrt{b^2-4ac} \\over 2a}$$"}</span></p>
      </div>
    </div>
  );
}
