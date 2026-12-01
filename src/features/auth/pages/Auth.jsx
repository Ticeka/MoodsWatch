import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mail, Lock, UserRound, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import lightThemeBg from '@/assets/light-theme.webp';
import darkThemeBg from '@/assets/dark-theme.webp';
import { useTheme } from '@/shared/contexts/ThemeContext';
import '../styles/Auth.css';

export function Auth() {
  const { signInWithEmail, signUpWithEmail, signInWithProvider, resetPassword, user, isLoading } = useAuth();
  const { theme } = useTheme();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const emailInputRef = useRef(null);

  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [providerLoading, setProviderLoading] = useState('');
  const [error, setError] = useState(null);
  const [resetMessage, setResetMessage] = useState('');

  const isDark = theme === 'dark';
  const usernameFieldId = 'auth-username';
  const emailFieldId = 'auth-email';
  const passwordFieldId = 'auth-password';
  const confirmPasswordFieldId = 'auth-confirm-password';

  useEffect(() => {
    if (!isLoading && user) {
      const from = location.state?.from?.pathname || '/';
      navigate(from, { replace: true });
    }
  }, [isLoading, user, location.state, navigate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError(null);
    setResetMessage('');

    if (!isLogin && password !== confirmPassword) {
      setError(t('auth.passwordsDoNotMatch'));
      return;
    }

    setLoading(true);

    try {
      const from = location.state?.from?.pathname || '/';

      if (isLogin) {
        await signInWithEmail(email, password);
        navigate(from, { replace: true });
      } else {
        await signUpWithEmail(email, password, username);
        navigate('/', { replace: true });
      }
    } catch (err) {
      setError(err.message || t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setResetMessage('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t('auth.enterEmailFirst'));
      emailInputRef.current?.focus();
      return;
    }

    setResetLoading(true);
    try {
      await resetPassword(trimmedEmail);
      const msg = t('auth.resetPasswordSent');
      setResetMessage(msg);
      toast.success(msg);
    } catch (err) {
      setError(err.message || t('auth.genericError'));
    } finally {
      setResetLoading(false);
    }
  };

  const handleProviderLogin = async (provider) => {
    setError(null);
    setResetMessage('');
    setProviderLoading(provider);
    try {
      await signInWithProvider(provider);
    } catch (err) {
      setError(err.message || t('auth.genericError'));
      setProviderLoading('');
    }
  };

  if (isLoading) {
    return (
      <div className="auth-root">
        <div className="auth-loading">
          <div className="auth-loading-spinner" />
          <p>{t('auth.loadingUser')}</p>
        </div>
      </div>
    );
  }

  if (user) return null;

  return (
    <div className="auth-root">
      {/* Full-page blurred image — sits behind right panel */}
      <div
        className={`auth-blur-bg ${isDark ? 'is-hidden' : 'is-active'}`}
        style={{ backgroundImage: `url(${lightThemeBg})` }}
        aria-hidden="true"
      />
      <div
        className={`auth-blur-bg ${isDark ? 'is-active' : 'is-hidden'}`}
        style={{ backgroundImage: `url(${darkThemeBg})` }}
        aria-hidden="true"
      />

      {/* Color + brightness overlay for form readability */}
      <div className="auth-blur-overlay" aria-hidden="true" />

      {/* Left decorative showcase panel (uses distinct story copy, no duplicate logo) */}
      <div className="auth-panel-left">
        <div
          className={`auth-panel-bg ${isDark ? 'is-hidden' : 'is-active'}`}
          style={{ backgroundImage: `url(${lightThemeBg})` }}
          aria-hidden="true"
        />
        <div
          className={`auth-panel-bg ${isDark ? 'is-active' : 'is-hidden'}`}
          style={{ backgroundImage: `url(${darkThemeBg})` }}
          aria-hidden="true"
        />

        <div className="auth-panel-spotlight">
          <div className="auth-panel-copy">
            <p>{t('auth.storyDescription')}</p>
          </div>

          <div className="auth-panel-highlights" aria-hidden="true">
            <span>{t('auth.storyPillWatchlist')}</span>
            <span>{t('auth.storyPillFavorites')}</span>
            <span>{t('auth.storyPillRecommendations')}</span>
          </div>
        </div>
      </div>

      {/* Right form panel */}
      <div className="auth-panel-right">
        <Link to="/" className="auth-back">
          <ArrowLeft size={16} />
          {t('titleDetail.backHome')}
        </Link>

        <div className="auth-form-wrapper animate-auth-in">
          <div className="auth-form-head">
            <p className="auth-eyebrow">
              {isLogin ? t('auth.signIn') : t('auth.signUp')}
            </p>
            <h1>{isLogin ? t('auth.welcomeBack') : t('auth.createCozyAccount')}</h1>
            <p className="auth-subhead">
              {isLogin ? t('auth.noAccount') : t('auth.haveAccount')}{' '}
              <button
                type="button"
                className="auth-toggle-link"
                onClick={() => {
                  setError(null);
                  setResetMessage('');
                  setIsLogin((v) => !v);
                }}
              >
                {isLogin ? t('auth.signUpNow') : t('auth.signInNow')}
              </button>
            </p>
          </div>

          {error && (
            <div className="auth-error" role="alert">
              <span className="auth-error-dot" />
              {error}
            </div>
          )}

          {resetMessage && (
            <div className="auth-success" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{resetMessage}</span>
            </div>
          )}

          <div className="auth-provider-stack">
            <button
              type="button"
              className="auth-provider-btn auth-provider-btn-google"
              onClick={() => handleProviderLogin('google')}
              disabled={loading || resetLoading || Boolean(providerLoading)}
              aria-label={t('auth.continueWithGoogle')}
              title={t('auth.continueWithGoogle')}
            >
              <span className="auth-provider-mark auth-provider-mark-google">G</span>
            </button>
            <button
              type="button"
              className="auth-provider-btn auth-provider-btn-facebook"
              onClick={() => handleProviderLogin('facebook')}
              disabled={loading || resetLoading || Boolean(providerLoading)}
              aria-label={t('auth.continueWithFacebook')}
              title={t('auth.continueWithFacebook')}
            >
              <span className="auth-provider-mark auth-provider-mark-facebook">f</span>
            </button>
          </div>

          <div className="auth-separator" aria-hidden="true">
            <span>{t('auth.orUseEmail')}</span>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {!isLogin && (
              <div className="auth-field">
                <label className="auth-field-label" htmlFor={usernameFieldId}>{t('auth.username')}</label>
                <div className="auth-input-wrap">
                  <UserRound size={17} className="auth-input-icon" />
                  <input
                    id={usernameFieldId}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required={!isLogin}
                    placeholder={t('auth.usernamePlaceholder')}
                  />
                </div>
              </div>
            )}

            <div className="auth-field">
              <label className="auth-field-label" htmlFor={emailFieldId}>{t('auth.email')}</label>
              <div className="auth-input-wrap">
                <Mail size={17} className="auth-input-icon" />
                <input
                  ref={emailInputRef}
                  id={emailFieldId}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder={t('auth.emailPlaceholder')}
                />
              </div>
            </div>

            <div className="auth-field">
              <div className="auth-field-row">
                <label className="auth-field-label" htmlFor={passwordFieldId}>{t('auth.password')}</label>
                {isLogin && (
                  <button
                    type="button"
                    className="auth-forgot"
                    onClick={handleForgotPassword}
                    disabled={resetLoading || loading}
                  >
                    {resetLoading ? t('auth.sendingReset') : t('auth.forgotPassword')}
                  </button>
                )}
              </div>
              <div className="auth-input-wrap">
                <Lock size={17} className="auth-input-icon" />
                <input
                  id={passwordFieldId}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder={t('auth.passwordHint')}
                />
              </div>
            </div>

            {!isLogin && (
              <div className="auth-field">
                <label className="auth-field-label" htmlFor={confirmPasswordFieldId}>{t('auth.confirmPassword')}</label>
                <div className="auth-input-wrap">
                  <Lock size={17} className="auth-input-icon" />
                  <input
                    id={confirmPasswordFieldId}
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required={!isLogin}
                    minLength={6}
                    placeholder={t('auth.confirmPasswordPlaceholder')}
                  />
                </div>
              </div>
            )}

            <button type="submit" className="auth-submit" disabled={loading || resetLoading}>
              {loading
                ? isLogin
                  ? t('common.loading')
                  : t('auth.creating')
                : isLogin
                  ? t('auth.signIn')
                  : t('auth.signUp')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default Auth;
