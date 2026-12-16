import { QueryCache, QueryClient } from '@tanstack/react-query';
import type { getSession } from './auth.api';
import { getApiStatus } from './client.api';

export const SESSION_KEY = ['session'] as const;
export const PANEL_DATA_KEY = ['panel-data'] as const;
export const LEADS_KEY = [...PANEL_DATA_KEY, 'leads'] as const;
export const TRIALS_KEY = [...PANEL_DATA_KEY, 'trials'] as const;
export const STATS_KEY = [...PANEL_DATA_KEY, 'stats'] as const;
export type PanelSession = Awaited<ReturnType<typeof getSession>> | null;

export const setSession = async (
  queryClient: QueryClient,
  session: PanelSession,
) => {
  await queryClient.cancelQueries({ queryKey: SESSION_KEY });
  queryClient.removeQueries({ queryKey: PANEL_DATA_KEY });
  queryClient.setQueryData(SESSION_KEY, session);
};

export const createPanelQueryClient = () => {
  const queryClient: QueryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (
          query.queryKey[0] === PANEL_DATA_KEY[0] &&
          getApiStatus(error) === 401
        )
          void setSession(queryClient, null);
      },
    }),
  });

  return queryClient;
};
