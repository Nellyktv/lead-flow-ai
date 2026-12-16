import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { PANEL_DATA_KEY, SESSION_KEY } from '../../../api/panel-query-client';
import { SESSION_CHANGE_KEY } from '../session-sync';

export const useSessionSync = () => {
  const queryClient = useQueryClient();

  useEffect(() => {
    const handleSessionChange = (event: StorageEvent) => {
      if (event.key !== SESSION_CHANGE_KEY || event.newValue === null) return;
      queryClient.removeQueries({ queryKey: PANEL_DATA_KEY });
      void queryClient.resetQueries({ queryKey: SESSION_KEY });
    };

    window.addEventListener('storage', handleSessionChange);
    return () => window.removeEventListener('storage', handleSessionChange);
  }, [queryClient]);
};
