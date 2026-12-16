import type { LeadDecision, PanelLead } from 'shared/panel';
import { getApiStatus } from '../../../api/client.api';
import { t } from '../../../shared/i18n/t';
import { useChangeStatus } from '../hooks/useChangeStatus';
import { STATUS_ACTIONS } from '../LeadsPage.constants';
import styles from '../LeadsPage.module.css';

interface Props {
  lead: PanelLead;
  trial?: boolean;
}

export const LeadActions = ({ lead, trial = false }: Props) => {
  const changeStatus = useChangeStatus(lead.id, trial);

  const handleChange = (status: LeadDecision) => changeStatus.mutate(status);

  return (
    <>
      {changeStatus.isError && (
        <p className="request-error" role="alert">
          {t(
            getApiStatus(changeStatus.error) === 409
              ? 'leads.conflict'
              : 'leads.changeError',
          )}
        </p>
      )}
      {lead.status === 'new' && (
        <div className={styles.actions}>
          {STATUS_ACTIONS.map(({ status, labelKey, className }) => (
            <button
              key={status}
              type="button"
              className={className}
              disabled={changeStatus.isPending}
              onClick={() => handleChange(status)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}
    </>
  );
};
