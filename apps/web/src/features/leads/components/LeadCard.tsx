import type { ReactNode } from 'react';
import type { PanelLead } from 'shared/panel';
import { t } from '../../../shared/i18n/t';
import { getServiceTitle } from '../../../shared/utils/panel-business';
import {
  formatDateTime,
  getLeadTitle,
  getMissingFields,
} from '../lead-presentation';
import { FIELDS } from '../LeadsPage.constants';
import styles from '../LeadsPage.module.css';
import { StatusBadge } from './StatusBadge';

interface Props {
  lead: PanelLead;
  askedClient: boolean;
  children?: ReactNode;
}

export const LeadCard = ({ lead, askedClient, children }: Props) => {
  const { fields, missing, status, createdAt } = lead;
  const details = FIELDS.flatMap(({ key, labelKey }) => {
    const value = fields[key];
    if (value === undefined) return [];
    return [
      {
        key,
        labelKey,
        value: key === 'service' ? getServiceTitle(String(value)) : value,
      },
    ];
  });
  const missingLabels = getMissingFields(missing);

  return (
    <article className={styles.detailSection}>
      <header className={styles.detailHeader}>
        <div>
          <h1>{getLeadTitle(fields.service)}</h1>
          <time className="muted" dateTime={createdAt}>
            {formatDateTime(createdAt)}
          </time>
        </div>
        <StatusBadge status={status} />
      </header>
      <h2>{t('leads.details')}</h2>
      {details.length ? (
        <dl className={styles.fields}>
          {details.map(({ key, labelKey, value }) => (
            <div key={key}>
              <dt>{t(labelKey)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="muted">{t('leads.noDetails')}</p>
      )}
      {missingLabels.length > 0 && (
        <div className={styles.missing}>
          <p>
            {t('leads.missing')}{' '}
            {askedClient && (
              <span className={styles.askedClient}>
                {t('leads.askedClient')}
              </span>
            )}
          </p>
          <ul>
            {missingLabels.map(({ key, labelKey }) => (
              <li key={key}>{t(labelKey)}</li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </article>
  );
};
