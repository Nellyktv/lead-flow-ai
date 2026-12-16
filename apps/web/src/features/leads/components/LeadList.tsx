import { Link } from 'react-router';
import type { PanelListItem } from 'shared/panel';
import { getLeadPath, getTrialPath } from '../../../routes/routePaths';
import { t } from '../../../shared/i18n/t';
import {
  formatDateTime,
  getLeadSummary,
  getLeadTitle,
  getMessagePreview,
} from '../lead-presentation';
import styles from '../LeadsPage.module.css';
import { StatusBadge } from './StatusBadge';

interface Props {
  items: PanelListItem[];
  trial?: boolean;
}

export const LeadList = ({ items, trial = false }: Props) => {
  if (!items.length)
    return <p className="request-state muted">{t('leads.empty')}</p>;

  return (
    <ul className={styles.list}>
      {items.map((lead) => {
        const { id, fields, status, createdAt, firstMessage } = lead;
        const summary = getLeadSummary(lead);
        const preview = getMessagePreview(firstMessage);

        return (
          <li className={styles.listItem} key={id}>
            <Link
              className={styles.leadLink}
              to={trial ? getTrialPath(id) : getLeadPath(id)}
            >
              <span className={styles.leadSummary}>
                <span className={styles.leadTitle}>
                  {getLeadTitle(fields.service)}
                </span>
                {summary && <span>{summary}</span>}
                {preview && <span className={styles.preview}>{preview}</span>}
                <span className={styles.leadMeta}>
                  <span>{t('leads.sourceTelegram')}</span>
                  <time dateTime={createdAt}>{formatDateTime(createdAt)}</time>
                </span>
              </span>
              <StatusBadge status={status} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
};
