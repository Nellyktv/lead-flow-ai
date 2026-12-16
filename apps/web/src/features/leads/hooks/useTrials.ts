import { useQuery } from '@tanstack/react-query';
import type { PanelRole } from 'shared/panel';
import { getTrials } from '../../../api/leads.api';
import { TRIALS_KEY } from '../../../api/panel-query-client';
import { TRIAL_REFRESH_INTERVAL_MS } from '../LeadsPage.constants';

export const useTrials = (role: PanelRole) =>
  useQuery({
    queryKey: [...TRIALS_KEY, role, 'list'],
    queryFn: getTrials,
    refetchInterval: ({ state }) => {
      const current = state.data;
      return current &&
        (role === 'owner' ||
          current.url ||
          current.connected ||
          current.items.length)
        ? TRIAL_REFRESH_INTERVAL_MS
        : false;
    },
  });
