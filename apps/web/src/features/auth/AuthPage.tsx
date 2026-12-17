import type { FormEvent } from 'react';
import { getApiStatus } from '../../api/client.api';
import { t } from '../../shared/i18n/t';
import { BUSINESS_NAME } from '../../shared/utils/panel-business';
import { getTrialStartError } from './auth-errors';
import { useAuth } from './hooks/useAuth';

const LOGIN_ERRORS = {
  401: 'auth.invalidPassword',
  429: 'auth.locked',
} as const;

const getLoginError = (error: unknown) => {
  const status = getApiStatus(error);
  return status === 401 || status === 429
    ? LOGIN_ERRORS[status]
    : 'auth.signInError';
};

interface Props {
  demoLinkError?: boolean;
}

export const AuthPage = ({ demoLinkError = false }: Props) => {
  const { signIn, startTrial } = useAuth();
  const busy = signIn.isPending || startTrial.isPending;
  const showDemoError =
    (signIn.isError && signIn.variables === undefined) ||
    (demoLinkError && signIn.isIdle && startTrial.isIdle);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = new FormData(form).get('password');
    if (typeof password === 'string' && password && !busy) {
      form.reset();
      startTrial.reset();
      signIn.mutate(password);
    }
  };

  const handleDemo = () => {
    startTrial.reset();
    signIn.mutate(undefined);
  };
  const handleStartTrial = () => {
    signIn.reset();
    startTrial.mutate();
  };

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-heading">
        <p className="brand">
          <span className="brand-mark" aria-hidden="true" />
          {BUSINESS_NAME}
        </p>
        <h1 id="login-heading">{t('app.title')}</h1>
        <p className="muted">{t('auth.description')}</p>
        <section className="login-demo" aria-labelledby="demo-heading">
          <h2 id="demo-heading">{t('trial.introTitle')}</h2>
          <p>{t('trial.intro')}</p>
          <div className="login-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={handleStartTrial}
            >
              {t('trial.start')}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={handleDemo}
            >
              {t('auth.demo')}
            </button>
          </div>
          {startTrial.isError && (
            <p className="request-error" role="alert">
              {t(getTrialStartError(startTrial.error))}
            </p>
          )}
          {showDemoError && (
            <p className="request-error" role="alert">
              {t('trial.viewError')}
            </p>
          )}
          {(startTrial.isPending ||
            (signIn.isPending && signIn.variables === undefined)) && (
            <p className="muted" role="status">
              {t('common.loading')}
            </p>
          )}
        </section>
        <form className="login-form" onSubmit={handleSubmit}>
          <h2>{t('auth.ownerSignIn')}</h2>
          <label htmlFor="owner-password">{t('auth.password')}</label>
          <input
            id="owner-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={busy}
          />
          {signIn.isError && signIn.variables !== undefined && (
            <p className="request-error" role="alert">
              {t(getLoginError(signIn.error))}
            </p>
          )}
          <button
            type="submit"
            className="button button-secondary"
            disabled={busy}
          >
            {t('auth.signIn')}
          </button>
        </form>
      </section>
    </main>
  );
};
