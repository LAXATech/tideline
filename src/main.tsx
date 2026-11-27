import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { supabaseConfigError } from './lib/supabase';
import './styles/tokens.css';
import './styles/app.css';

function ConfigError() {
  return (
    <div className="auth-page">
      <div className="post-card" style={{ maxWidth: 560, padding: 24 }}>
        <h1 style={{ fontFamily: 'var(--font-display)', marginTop: 0 }}>Configuration required</h1>
        <p style={{ lineHeight: 1.6, marginBottom: 12 }}>{supabaseConfigError}</p>
        <p style={{ lineHeight: 1.6, marginBottom: 0 }}>
          On Vercel, open Project Settings → Environment Variables, add both variables for
          Production and Preview, then redeploy. Environment variables are read at build time,
          so a redeploy is required.
        </p>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {supabaseConfigError ? <ConfigError /> : <App />}
  </React.StrictMode>
);
