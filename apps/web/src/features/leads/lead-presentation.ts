import type { PanelLead } from 'shared/panel';
import { t } from '../../shared/i18n/t';
import {
  BUSINESS_TIME_ZONE,
  getServiceTitle,
} from '../../shared/utils/panel-business';
import { FIELDS } from './LeadsPage.constants';

const DATE_TIME = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: BUSINESS_TIME_ZONE,
});
const NUMBER = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 21 });
const FIELD_LIST = new Intl.ListFormat('ru-RU');
const MAX_PREVIEW_LENGTH = 120;

export const formatDateTime = (date: string) =>
  DATE_TIME.format(new Date(date));

export const getLeadTitle = (service?: string) =>
  service ? getServiceTitle(service) : t('leads.untitled');

export const getMissingFields = (missing: PanelLead['missing']) =>
  FIELDS.filter(({ key }) => missing.includes(key));

export const getLeadSummary = ({ fields, missing }: PanelLead) => {
  if (missing.length) {
    const labels = getMissingFields(missing).map(({ labelKey }) =>
      t(labelKey).toLocaleLowerCase('ru'),
    );
    return t('leads.summaryMissing').replace(
      '{fields}',
      FIELD_LIST.format(labels),
    );
  }

  const { areaM2, deadline } = fields;
  const area =
    areaM2 === undefined
      ? undefined
      : t('leads.summaryArea').replace('{area}', NUMBER.format(areaM2));
  return [area, deadline].filter(Boolean).join(' · ');
};

export const getMessagePreview = (message: string | null) => {
  if (!message) return '';

  const text = message.trim().replace(/\s+/gu, ' ');
  const characters = Array.from(text);
  return characters.length > MAX_PREVIEW_LENGTH
    ? `${characters
        .slice(0, MAX_PREVIEW_LENGTH - 1)
        .join('')
        .trimEnd()}…`
    : text;
};
