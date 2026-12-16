import { LEAD_FIELDS, LEAD_STATUSES, type LeadDecision } from 'shared/panel';
import type { TextKey } from '../../shared/i18n/t';

export const TRIAL_REFRESH_INTERVAL_MS = 5_000;

export const STATUS_LABELS = {
  new: 'leads.status.new',
  taken: 'leads.status.taken',
  rejected: 'leads.status.rejected',
} as const;

export const STATUS_FILTERS = [
  { key: '', labelKey: 'leads.filter.all' },
  ...LEAD_STATUSES.map((key) => ({
    key,
    labelKey:
      key === 'taken' ? STATUS_LABELS.taken : (`leads.filter.${key}` as const),
  })),
] as const;

export const FIELDS = LEAD_FIELDS.map((key) => ({
  key,
  labelKey: `leads.field.${key}` as const,
}));

export const STATUS_ACTIONS = [
  { status: 'taken', labelKey: 'leads.take', className: 'button' },
  {
    status: 'rejected',
    labelKey: 'leads.reject',
    className: 'button button-secondary',
  },
] satisfies ReadonlyArray<{
  status: LeadDecision;
  labelKey: TextKey;
  className: string;
}>;

export const MESSAGE_SENDER_LABELS = {
  client: 'leads.sender.client',
  studio: 'leads.sender.studio',
} as const;
