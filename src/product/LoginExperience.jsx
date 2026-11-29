import { useState } from 'react';
import { ArrowLeft, Check, Eye, EyeOff, KeyRound, Mail, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import ProductLogo from './ProductLogo';

export default function LoginExperience() {
  const { passwordRecovery, clearPasswordRecovery } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'forgot'
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verify, setVerify] = useState(false);

  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;

  const submit = async (event) => {
    event.preventDefault();
    setState('working');
    setError('');
    setNotice('');

    if (passwordRecovery) {
      if (password.length < 6) {
        setState('idle');
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setState('idle');
        setError('Passwords do not match.');
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      setState('idle');
      if (updateError) {
        setError(updateError.message);
        return;
      }
      clearPasswordRecovery?.();
      setNotice('Password updated. Redirecting…');
      return;
    }

    if (mode === 'forgot') {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
      setState('idle');
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setNotice('If an account exists for that email, a password reset link has been sent.');
      return;
    }

    if (mode === 'signin') {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setState('idle');
      if (authError) {
        setError(authError.message);
        return;
      }
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: redirectTo },
    });
    setState('idle');
    if (signUpError) {
      setError(signUpError.message);
      return;
    }
    if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
      setError('An account with this email may already exist. Try signing in or resetting your password.');
      return;
    }
    setVerify(true);
  };

  const resend = async () => {
    setState('working');
    setError('');
    setNotice('');
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
      options: { emailRedirectTo: redirectTo },
    });
    setState('idle');
    if (resendError) {
      setError(resendError.message);
      return;
    }
    setNotice('Verification email sent. Check your inbox and spam folder.');
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setNotice('');
  };

  return (
    <main className="entry-experience">
      <div className="entry-ambient" />
      <section className="entry-brand">
        <div className="entry-mark"><ProductLogo size={46} /></div>
        <p className="eyebrow">Workout Tracker Pro</p>
        <h1>Train with<br />intention.</h1>
        <p>A private training space built around the work you actually do.</p>
      </section>

      {passwordRecovery ? (
        <section className="entry-card">
          <div className="verify-icon"><KeyRound size={22} /></div>
          <p className="eyebrow">Password recovery</p>
          <h2>Set a new password.</h2>
          <form onSubmit={submit}>
            <label>
              New password
              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 6 characters"
                  minLength={6}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>
            <label>
              Confirm password
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Re-enter your password"
                minLength={6}
                required
              />
            </label>
            {error && <div className="entry-error" role="alert">{error}</div>}
            {notice && <div className="entry-notice" role="status">{notice}</div>}
            <button className="primary-action" type="submit" disabled={state === 'working'}>
              {state === 'working' ? 'Updating password…' : 'Update password'}
            </button>
          </form>
        </section>
      ) : verify ? (
        <section className="entry-card verify-card">
          <div className="verify-icon"><Mail size={22} /></div>
          <p className="eyebrow">One more step</p>
          <h2>Check your email.</h2>
          <p>We sent a verification link to <strong>{email}</strong>. Verify your account, then return to continue.</p>
          {error && <div className="entry-error" role="alert">{error}</div>}
          {notice && <div className="entry-notice" role="status">{notice}</div>}
          <button className="primary-action" type="button" disabled={state === 'working'} onClick={resend}>
            {state === 'working' ? <RefreshCw className="spin" size={16} /> : 'Resend verification'}
          </button>
          <button
            className="text-action"
            type="button"
            onClick={() => { setVerify(false); switchMode('signin'); }}
          >
            <ArrowLeft size={15} /> Back to sign in
          </button>
        </section>
      ) : (
        <section className="entry-card">
          <p className="eyebrow">
            {mode === 'signin' ? 'Welcome back' : mode === 'signup' ? 'Create your account' : 'Account recovery'}
          </p>
          <h2>
            {mode === 'signin'
              ? 'Pick up where you left off.'
              : mode === 'signup'
                ? 'Start your training story.'
                : 'Reset your password.'}
          </h2>
          <form onSubmit={submit}>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            {mode !== 'forgot' && (
              <label>
                Password
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 6 characters"
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
            )}
            {error && <div className="entry-error" role="alert">{error}</div>}
            {notice && <div className="entry-notice" role="status">{notice}</div>}
            <button className="primary-action" type="submit" disabled={state === 'working'}>
              {state === 'working'
                ? 'Securing your session…'
                : mode === 'signin'
                  ? 'Sign in'
                  : mode === 'signup'
                    ? 'Create account'
                    : 'Send reset link'}
            </button>
          </form>

          {mode === 'signin' && (
            <button className="entry-toggle" type="button" onClick={() => switchMode('forgot')}>
              Forgot your password?
            </button>
          )}
          <button
            className="entry-toggle"
            type="button"
            onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
          >
            {mode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
          <p className="entry-privacy">
            <Check size={13} /> Your workouts remain scoped to your authenticated account.
          </p>
        </section>
      )}
    </main>
  );
}
