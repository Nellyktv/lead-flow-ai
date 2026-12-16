import { useOutletContext } from 'react-router';
import type { PanelContext } from '../../routes/PanelLayout';
import { RequestState } from '../../shared/components/RequestState';
import { t } from '../../shared/i18n/t';
import { useLeadFilterStore } from '../../store/LeadFilterStore';
import { LeadList } from './components/LeadList';
import { StatusFilter } from './components/StatusFilter';
import { TrialPanel } from './components/TrialPanel';
import { useLeads } from './hooks/useLeads';
import styles from './LeadsPage.module.css';

export const LeadsPage = () => {
  const { role, filterStore } = useOutletContext<PanelContext>();
  const { status, setStatus } = useLeadFilterStore(filterStore);
  const leads = useLeads(role, status);

  const handleRetry = () => void leads.refetch();

  return (
    <>
      <TrialPanel role={role} />
      <div className={styles.pageHeading}>
        <h1>{t('leads.heading')}</h1>
        <StatusFilter status={status} onChange={setStatus} />
      </div>
      {leads.isPending && <RequestState />}
      {leads.isError && (
        <RequestState error="leads.listError" onRetry={handleRetry} />
      )}
      {leads.isSuccess && <LeadList items={leads.data.items} />}
    </>
  );
};
