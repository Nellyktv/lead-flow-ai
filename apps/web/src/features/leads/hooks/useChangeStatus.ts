import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { LeadDecision } from 'shared/panel';
import { getApiStatus } from '../../../api/client.api';
import { updateLeadStatus } from '../../../api/leads.api';
import {
  PANEL_DATA_KEY,
  SESSION_KEY,
  setSession,
  type PanelSession,
} from '../../../api/panel-query-client';

export const useChangeStatus = (id: string, trial = false) => {
  const queryClient = useQueryClient();
  const getCurrentSession = () =>
    queryClient.getQueryData<PanelSession>(SESSION_KEY);

  return useMutation({
    mutationFn: (status: LeadDecision) =>
      trial ? updateLeadStatus(id, status, true) : updateLeadStatus(id, status),
    onMutate: getCurrentSession,
    onSettled: async (_result, error, _status, session) => {
      if (!session || getCurrentSession() !== session) return;
      const status = getApiStatus(error);
      if (status === 401) await setSession(queryClient, null);
      if (!error || status === 409)
        await queryClient.invalidateQueries({ queryKey: PANEL_DATA_KEY });
    },
  });
};
