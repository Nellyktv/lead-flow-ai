import { LeadDetailsPage } from '../features/leads/LeadDetailsPage';
import { LeadsPage } from '../features/leads/LeadsPage';
import { StatsPage } from '../features/stats/StatsPage';
import { LEAD_PATH, LEADS_PATH, STATS_PATH, TRIAL_PATH } from './routePaths';

export const PANEL_ROUTES = [
  { path: LEADS_PATH, element: <LeadsPage /> },
  { path: LEAD_PATH, element: <LeadDetailsPage /> },
  { path: TRIAL_PATH, element: <LeadDetailsPage trial /> },
  { path: STATS_PATH, element: <StatsPage /> },
];
