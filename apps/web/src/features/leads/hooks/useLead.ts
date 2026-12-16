import { useQuery } from '@tanstack/react-query';
import type { PanelRole } from 'shared/panel';
import { getLead } from '../../../api/leads.api';
import { LEADS_KEY, TRIALS_KEY } from '../../../api/panel-query-client';
import { TRIAL_REFRESH_INTERVAL_MS } from '../LeadsPage.constants';

export const useLead = (role: PanelRole, id?: string, trial = false) =>
  useQuery({
    queryKey: [...(trial ? TRIALS_KEY : LEADS_KEY), role, 'detail', id],
    queryFn: () => (trial ? getLead(id ?? '', true) : getLead(id ?? '')),
    enabled: Boolean(id),
    refetchInterval: ({ state }) =>
      trial && !state.error ? TRIAL_REFRESH_INTERVAL_MS : false,
  });
