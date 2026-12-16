import { useMutation, useQueryClient } from '@tanstack/react-query';
import { login, loginDemo, logout } from '../../../api/auth.api';
import { setSession, type PanelSession } from '../../../api/panel-query-client';
import { notifySessionChange } from '../session-sync';

export const useAuth = () => {
  const queryClient = useQueryClient();

  const handleSessionChange = async (session: PanelSession) => {
    await setSession(queryClient, session);
    notifySessionChange();
  };

  const signIn = useMutation({
    gcTime: 0,
    mutationFn: (password?: string) =>
      password === undefined ? loginDemo() : login(password),
    onSuccess: handleSessionChange,
  });
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => handleSessionChange(null),
  });

  return { signIn, signOut };
};
