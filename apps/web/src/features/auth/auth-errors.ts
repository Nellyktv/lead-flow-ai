import { getApiStatus } from '../../api/client.api';

export const getTrialStartError = (error: unknown) =>
  getApiStatus(error) === 429 ? 'trial.startLimited' : 'trial.startError';
