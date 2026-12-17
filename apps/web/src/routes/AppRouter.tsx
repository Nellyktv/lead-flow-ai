import { Navigate, Route, Routes } from 'react-router';
import { AuthPage } from '../features/auth/AuthPage';
import { useDemoLink } from '../features/auth/hooks/useDemoLink';
import { useSession } from '../features/auth/hooks/useSession';
import { useSessionSync } from '../features/auth/hooks/useSessionSync';
import { RequestState } from '../shared/components/RequestState';
import { PANEL_ROUTES } from './AllRoutes';
import { PanelLayout } from './PanelLayout';
import { LEADS_PATH, LOGIN_PATH } from './routePaths';

export const AppRouter = () => {
  const session = useSession();
  const demoLink = useDemoLink(session);
  useSessionSync();

  const showSessionError = session.isError && !demoLink.isEntering;
  const handleRetry = () => void session.refetch();

  if (session.isError && demoLink.showError) return <AuthPage demoLinkError />;

  if (session.isPending || session.isError || demoLink.isEntering) {
    return (
      <main className="panel-main">
        <RequestState
          error={showSessionError ? 'auth.sessionError' : undefined}
          onRetry={showSessionError ? handleRetry : undefined}
        />
      </main>
    );
  }

  return (
    <Routes>
      {session.data ? (
        <Route
          element={
            <PanelLayout key={session.data.role} role={session.data.role} />
          }
        >
          {PANEL_ROUTES.map(({ path, element }) => (
            <Route key={path} path={path} element={element} />
          ))}
          <Route path="*" element={<Navigate to={LEADS_PATH} replace />} />
        </Route>
      ) : (
        <>
          <Route
            path={LOGIN_PATH}
            element={<AuthPage demoLinkError={demoLink.showError} />}
          />
          <Route path="*" element={<Navigate to={LOGIN_PATH} replace />} />
        </>
      )}
    </Routes>
  );
};
