import type { LeadStatus } from 'shared/panel';
import { t } from '../../../shared/i18n/t';
import { STATUS_LABELS } from '../LeadsPage.constants';
import styles from '../LeadsPage.module.css';

interface Props {
  status: LeadStatus;
}

export const StatusBadge = ({ status }: Props) => (
  <span className={styles.badge} data-status={status}>
    {t(STATUS_LABELS[status])}
  </span>
);
