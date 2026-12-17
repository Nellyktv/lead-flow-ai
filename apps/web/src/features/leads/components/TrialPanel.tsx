import { NEW_LEAD_START_PAYLOAD, type PanelRole } from 'shared/panel';
import { RequestState } from '../../../shared/components/RequestState';
import { t } from '../../../shared/i18n/t';
import { getTrialStartError } from '../../auth/auth-errors';
import { useAuth } from '../../auth/hooks/useAuth';
import { useTrials } from '../hooks/useTrials';
import styles from '../LeadsPage.module.css';
import { LeadList } from './LeadList';

interface Props {
  role: PanelRole;
}

export const TrialPanel = ({ role }: Props) => {
  const { startTrial } = useAuth();
  const trials = useTrials(role);
  const { url, connected, items } = trials.data ?? {};
  const hasLead = Boolean(items?.length);
  const isOwner = role === 'owner';
  const isNewLeadUrl = url?.endsWith(`?start=${NEW_LEAD_START_PAYLOAD}`);
  const canActivate = url && !isNewLeadUrl && !connected && !hasLead;
  const canCreateAnother = isNewLeadUrl && connected && hasLead;
  const handleStart = () => startTrial.mutate();
  const handleRetry = () => void trials.refetch();

  if (isOwner && !hasLead) return null;

  return (
    <section className={styles.trialPanel} aria-labelledby="trial-heading">
      <h2 id="trial-heading">
        {t(isOwner ? 'trial.ownerTitle' : 'trial.title')}
      </h2>
      {trials.isPending && <RequestState />}
      {trials.isError && (
        <RequestState error="trial.listError" onRetry={handleRetry} />
      )}
      {!trials.isError && trials.data && !isOwner && (
        <>
          {url && (canActivate || canCreateAnother) && (
            <>
              <p>
                {t(
                  canCreateAnother
                    ? 'trial.newLeadInstructions'
                    : 'trial.openInstructions',
                )}
              </p>
              <a className="button" href={url} target="_blank" rel="noreferrer">
                {t(canCreateAnother ? 'trial.newLead' : 'trial.open')}
              </a>
            </>
          )}
          {(canActivate || connected) && !hasLead && (
            <>
              {connected && (
                <p className={styles.trialStatus} role="status">
                  {t('trial.waiting')}
                </p>
              )}
              <p className="muted">{t('trial.example')}</p>
            </>
          )}
          {!(canActivate || connected || hasLead) && (
            <>
              <p>{t('trial.intro')}</p>
              <button
                type="button"
                className="button button-secondary"
                onClick={handleStart}
                disabled={startTrial.isPending}
              >
                {t('trial.start')}
              </button>
              {startTrial.isError && (
                <p className="request-error" role="alert">
                  {t(getTrialStartError(startTrial.error))}
                </p>
              )}
            </>
          )}
          <p className="muted">{t('trial.privacy')}</p>
        </>
      )}
      {!trials.isError && items && hasLead && <LeadList items={items} trial />}
    </section>
  );
};
