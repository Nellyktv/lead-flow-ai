import { generatePath } from 'react-router';

export const LOGIN_PATH = '/login';
export const LEADS_PATH = '/leads';
export const LEAD_PATH = '/leads/:id';
export const STATS_PATH = '/stats';

export const getLeadPath = (id: string) => generatePath(LEAD_PATH, { id });
