import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { LEADS_PATH, LOGIN_PATH } from '../../../routes/routePaths';
import { useAuth } from './useAuth';
import type { useSession } from './useSession';

const DEMO_PARAM = 'demo';

type SessionQuery = Pick<
  ReturnType<typeof useSession>,
  'data' | 'isFetching' | 'isSuccess' | 'isError'
>;

const hasDemoParam = (search: string) => {
  const [value, duplicate] = new URLSearchParams(search).getAll(DEMO_PARAM);
  return value === '1' && duplicate === undefined;
};

const didDemoRequestFail = (state: unknown) =>
  typeof state === 'object' &&
  state !== null &&
  'demoLinkError' in state &&
  state.demoLinkError === true;

export const useDemoLink = ({
  data,
  isFetching,
  isSuccess,
  isError: sessionFailed,
}: SessionQuery) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const { mutate, isPending, isError } = signIn;
  const attemptedLink = useRef<string | null>(null);
  const isDemoLink =
    location.pathname === LEADS_PATH && hasDemoParam(location.search);

  useEffect(() => {
    if (!isDemoLink || isFetching) return;
    const attempted = attemptedLink.current === location.key;
    if (sessionFailed || (attempted && isError && !data)) {
      void navigate(LOGIN_PATH, {
        replace: true,
        state: { demoLinkError: true },
      });
      return;
    }
    if (!isSuccess) return;

    if (data) {
      const search = new URLSearchParams(location.search);
      search.delete(DEMO_PARAM);
      void navigate(
        {
          pathname: LEADS_PATH,
          search: search.toString(),
          hash: location.hash,
        },
        { replace: true, state: location.state },
      );
      return;
    }

    if (attempted || isPending) return;

    // Strict Mode can run the effect again before the mutation state updates.
    attemptedLink.current = location.key;
    mutate(undefined);
  }, [
    data,
    isDemoLink,
    isError,
    isFetching,
    isPending,
    isSuccess,
    sessionFailed,
    location,
    mutate,
    navigate,
  ]);

  return {
    isEntering: isDemoLink && (!data || sessionFailed),
    showError:
      location.pathname === LOGIN_PATH && didDemoRequestFail(location.state),
  };
};
