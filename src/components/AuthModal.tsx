import React, { useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { Anchor, Eye, EyeOff } from 'lucide-react';
import { toSafeErrorMessage } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { isValidEmail, validatePasswordStrength } from '../lib/validation';

interface AuthModalProps {
  onAuthSuccess: (session: Session | null) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onAuthSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Register form (Name, Email, Password, Confirm Password)
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [privacyConsent, setPrivacyConsent] = useState(false);

  // Password reset form
  const [resetEmail, setResetEmail] = useState('');

  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');

    try {
      const cleanEmail = loginEmail.trim().toLowerCase();
      if (!cleanEmail || !loginPassword) {
        throw new Error('Email and password are required.');
      }

      const { data, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: loginPassword,
      });

      if (signInErr) {
        if (signInErr.message.toLowerCase().includes('email not confirmed')) {
          throw new Error(
            'Please confirm your email address before logging in. Check your inbox for the verification link.'
          );
        }
        if (signInErr.message.toLowerCase().includes('invalid login credentials')) {
          throw new Error(
            'Invalid email or password. If you have not registered yet, switch to Register to create an account.'
          );
        }
        throw signInErr;
      }

      onAuthSuccess(data.session);
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Unable to log in'));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');

    try {
      const cleanName = name.trim();
      const cleanEmail = email.trim().toLowerCase();

      if (!cleanName || !cleanEmail || !password || !confirmPassword) {
        throw new Error('Name, email, password, and confirm password are required.');
      }
      if (cleanName.length > 80 || !isValidEmail(cleanEmail)) {
        throw new Error('Please enter a valid name (max 80 characters) and email address.');
      }
      const strengthError = validatePasswordStrength(password);
      if (strengthError) {
        throw new Error(strengthError);
      }
      if (password !== confirmPassword) {
        throw new Error('Passwords do not match.');
      }
      if (!privacyConsent) {
        throw new Error('Please acknowledge the data privacy notice to create an account.');
      }

      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            name: cleanName,
          },
        },
      });

      if (signUpErr) {
        throw signUpErr;
      }

      if (data.user && data.session) {
        onAuthSuccess(data.session);
      } else {
        setNotice(
          'Account created! Please check your email to confirm your address, then log in.'
        );
        setLoginEmail(cleanEmail);
        setLoginPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Registration failed'));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');

    try {
      const cleanEmail = resetEmail.trim().toLowerCase();
      if (!cleanEmail || !isValidEmail(cleanEmail)) {
        throw new Error('Please enter a valid email address.');
      }

      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });
      if (resetErr) throw resetErr;

      setNotice('If an account exists for that email, a password reset link has been sent.');
      setMode('login');
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Unable to send password reset email.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark" aria-hidden="true">
            <Anchor size={20} />
          </div>
          <div>
            <h1 className="auth-title">Tideline</h1>
            <p className="auth-subtitle">Connect with local anglers and plan fishing trips together.</p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`filter-chip ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`filter-chip ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError('');
              setNotice('');
            }}
          >
            Register
          </button>
        </div>

        {notice && (
          <div
            className="privacy-note-pill"
            style={{ width: '100%', marginBottom: 14, background: 'var(--accent-seaglass-soft)', color: 'var(--accent-seaglass)', borderColor: 'var(--accent-seaglass)' }}
          >
            {notice}
          </div>
        )}

        {error && <div className="error-banner">{error}</div>}

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="auth-form">
            <div className="form-field">
              <label className="form-label" htmlFor="login-email">
                Email
              </label>
              <input
                id="login-email"
                className="input-field"
                type="email"
                required
                maxLength={254}
                placeholder="you@example.com"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="login-password">
                Password
              </label>
              <div className="password-field-wrap">
                <input
                  id="login-password"
                  className="input-field password-input"
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  placeholder="Enter your password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showLoginPassword}
                >
                  {showLoginPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Logging in…' : 'Login'}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ alignSelf: 'center' }}
              onClick={() => {
                setResetEmail(loginEmail);
                setError('');
                setNotice('');
                setMode('reset');
              }}
            >
              Forgot password?
            </button>
          </form>
        ) : mode === 'reset' ? (
          <form onSubmit={handlePasswordReset} className="auth-form">
            <div className="form-field">
              <label className="form-label" htmlFor="reset-email">
                Account Email
              </label>
              <input
                id="reset-email"
                className="input-field"
                type="email"
                required
                maxLength={254}
                placeholder="you@example.com"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
              />
              <span className="form-hint">
                We&apos;ll send a password reset link if an account exists for this email.
              </span>
            </div>

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Sending…' : 'Send Reset Link'}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ alignSelf: 'center' }}
              onClick={() => {
                setError('');
                setMode('login');
              }}
            >
              Back to Login
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="auth-form">
            <div className="form-field">
              <label className="form-label" htmlFor="register-name">
                Name
              </label>
              <input
                id="register-name"
                className="input-field"
                type="text"
                required
                maxLength={80}
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="register-email">
                Email
              </label>
              <input
                id="register-email"
                className="input-field"
                type="email"
                required
                maxLength={254}
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="register-password">
                Password
              </label>
              <div className="password-field-wrap">
                <input
                  id="register-password"
                  className="input-field password-input"
                  type={showRegisterPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowRegisterPassword((prev) => !prev)}
                  aria-label={showRegisterPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showRegisterPassword}
                >
                  {showRegisterPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="register-confirm-password">
                Confirm Password
              </label>
              <div className="password-field-wrap">
                <input
                  id="register-confirm-password"
                  className="input-field password-input"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  placeholder="Re-enter your password"
                  aria-invalid={passwordsMismatch}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  aria-pressed={showConfirmPassword}
                >
                  {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {passwordsMismatch && (
                <span className="form-hint" role="alert" style={{ color: '#8f3517', fontWeight: 500 }}>
                  Passwords do not match.
                </span>
              )}
            </div>

            <label className="form-hint" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, lineHeight: 1.45 }}>
              <input
                type="checkbox"
                checked={privacyConsent}
                onChange={(e) => setPrivacyConsent(e.target.checked)}
                required
                style={{ marginTop: 3 }}
              />
              <span>
                I consent to Tideline processing my name and email to manage my account and community posts. Your email is never shown publicly, and you can delete your account and all data anytime from Profile.
              </span>
            </label>

            <button
              className="btn btn-primary"
              type="submit"
              disabled={loading || passwordsMismatch || !privacyConsent}
              style={{ width: '100%' }}
            >
              {loading ? 'Creating account…' : 'Create Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
