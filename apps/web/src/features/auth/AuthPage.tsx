import type { FormEvent } from 'react';
import { getApiStatus } from '../../api/client.api';
import { t } from '../../shared/i18n/t';
import { BUSINESS_NAME } from '../../shared/utils/panel-business';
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

export const AuthPage = () => {
  const { signIn } = useAuth();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = new FormData(form).get('password');
    if (typeof password === 'string' && password && !signIn.isPending) {
      form.reset();
      signIn.mutate(password);
    }
  };

  const handleDemo = () => signIn.mutate(undefined);

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-heading">
        <p className="brand">
          <span className="brand-mark" aria-hidden="true" />
          {BUSINESS_NAME}
        </p>
        <h1 id="login-heading">{t('app.title')}</h1>
        <p className="muted">{t('auth.description')}</p>
        <form className="login-form" onSubmit={handleSubmit}>
          <label htmlFor="owner-password">{t('auth.password')}</label>
          <input
            id="owner-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={signIn.isPending}
          />
          {signIn.isError && (
            <p className="request-error" role="alert">
              {t(getLoginError(signIn.error))}
            </p>
          )}
          {signIn.isPending && <p role="status">{t('common.loading')}</p>}
          <div className="login-actions">
            <button
              type="submit"
              className="button"
              disabled={signIn.isPending}
            >
              {t('auth.signIn')}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={signIn.isPending}
              onClick={handleDemo}
            >
              {t('auth.demo')}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
};
