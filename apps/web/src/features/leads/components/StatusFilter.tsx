import type { ChangeEvent } from 'react';
import type { LeadStatus } from 'shared/panel';
import { t } from '../../../shared/i18n/t';
import { STATUS_FILTERS } from '../LeadsPage.constants';
import styles from '../LeadsPage.module.css';

interface Props {
  status?: LeadStatus;
  onChange: (status?: LeadStatus) => void;
}

export const StatusFilter = ({ status, onChange }: Props) => {
  const handleChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const selected = STATUS_FILTERS.find(
      ({ key }) => key === event.currentTarget.value,
    );
    onChange(selected?.key || undefined);
  };

  return (
    <label className={styles.filter}>
      {t('leads.filter')}
      <select value={status ?? ''} onChange={handleChange}>
        {STATUS_FILTERS.map(({ key, labelKey }) => (
          <option key={key} value={key}>
            {t(labelKey)}
          </option>
        ))}
      </select>
    </label>
  );
};
