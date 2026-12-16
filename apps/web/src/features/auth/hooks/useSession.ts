import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSession } from '../../../api/auth.api';
import { getApiStatus } from '../../../api/client.api';
import {
  PANEL_DATA_KEY,
  SESSION_KEY,
  type PanelSession,
} from '../../../api/panel-query-client';

export const useSession = () => {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal }): Promise<PanelSession> => {
      const previous = queryClient.getQueryData<PanelSession>(SESSION_KEY);
      try {
        const session = await getSession();
        if (!signal.aborted && previous?.role !== session.role)
          queryClient.removeQueries({ queryKey: PANEL_DATA_KEY });
        return session;
      } catch (error) {
        if (getApiStatus(error) !== 401) throw error;
        if (!signal.aborted)
          queryClient.removeQueries({ queryKey: PANEL_DATA_KEY });
        return null;
      }
    },
  });
};
