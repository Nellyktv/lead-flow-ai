import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import type { PanelRole } from 'shared/panel';
import { useAuth } from '../features/auth/hooks/useAuth';
import { t } from '../shared/i18n/t';
import { BUSINESS_NAME } from '../shared/utils/panel-business';
import {
  createLeadFilterStore,
  type LeadFilterStore,
} from '../store/LeadFilterStore';
import { LEADS_PATH, STATS_PATH } from './routePaths';

interface Props {
  role: PanelRole;
}

export interface PanelContext {
  role: PanelRole;
  filterStore: LeadFilterStore;
}

export const PanelLayout = ({ role }: Props) => {
  const [filterStore] = useState(createLeadFilterStore);
  const { signOut } = useAuth();
  const context: PanelContext = { role, filterStore };

  const handleSignOut = () => signOut.mutate();

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <Link className="brand" to={LEADS_PATH}>
            <span className="brand-mark" aria-hidden="true" />
            {BUSINESS_NAME}
          </Link>
          <div className="header-actions">
            <button
              type="button"
              className="button button-secondary"
              disabled={signOut.isPending}
              onClick={handleSignOut}
            >
              {t('auth.signOut')}
            </button>
          </div>
        </div>
      </header>
      <main className="panel-main">
        {role === 'demo' && <p className="demo-banner">{t('auth.demoMode')}</p>}
        <nav className="panel-nav" aria-label={t('app.title')}>
          <NavLink to={LEADS_PATH}>{t('leads.heading')}</NavLink>
          <NavLink to={STATS_PATH}>{t('stats.heading')}</NavLink>
        </nav>
        {signOut.isError && (
          <p className="request-error" role="alert">
            {t('auth.signOutError')}
          </p>
        )}
        <Outlet context={context} />
      </main>
    </>
  );
};
