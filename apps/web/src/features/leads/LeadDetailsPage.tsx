import { Link, useOutletContext, useParams } from 'react-router';
import { getApiStatus } from '../../api/client.api';
import type { PanelContext } from '../../routes/PanelLayout';
import { LEADS_PATH } from '../../routes/routePaths';
import { RequestState } from '../../shared/components/RequestState';
import { t } from '../../shared/i18n/t';
import { LeadActions } from './components/LeadActions';
import { LeadCard } from './components/LeadCard';
import { LeadMessages } from './components/LeadMessages';
import { useLead } from './hooks/useLead';
import styles from './LeadsPage.module.css';

interface Props {
  trial?: boolean;
}

export const LeadDetailsPage = ({ trial = false }: Props) => {
  const { id } = useParams();
  const { role } = useOutletContext<PanelContext>();
  const detail = useLead(role, id, trial);

  const handleRetry = () => void detail.refetch();
  const status = getApiStatus(detail.error);
  const notFound = status === 404 || status === 400;

  return (
    <>
      <Link to={LEADS_PATH} className={styles.backLink}>
        {t('leads.back')}
      </Link>
      {detail.isPending && <RequestState />}
      {detail.isError && (
        <RequestState
          error={notFound ? 'leads.notFound' : 'leads.detailError'}
          onRetry={notFound ? undefined : handleRetry}
        />
      )}
      {detail.isSuccess && (
        <>
          {trial && <p className="demo-banner">{t('trial.detailLabel')}</p>}
          <div className={styles.detailGrid}>
            <LeadCard
              lead={detail.data.lead}
              askedClient={detail.data.messages.some(
                ({ from, text }) => from === 'studio' && text.includes('?'),
              )}
            >
              {(role === 'owner' || trial) && (
                <LeadActions
                  key={detail.data.lead.id}
                  lead={detail.data.lead}
                  trial={trial}
                />
              )}
            </LeadCard>
            <LeadMessages messages={detail.data.messages} />
          </div>
        </>
      )}
    </>
  );
};
