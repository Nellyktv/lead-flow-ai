export const SESSION_CHANGE_KEY = 'lead-flow:session-changed';

export const notifySessionChange = () => {
  try {
    window.localStorage.setItem(SESSION_CHANGE_KEY, 'true');
    window.localStorage.removeItem(SESSION_CHANGE_KEY);
  } catch {
    // A window focus still revalidates the session if storage is disabled.
  }
};
