import type { FastifyRequest } from 'fastify';
import type { PanelRole, PanelWeekStats } from 'shared';
import { getSessionRole } from '../middleware/session.js';

export const createWeekStatsHandler =
  (getStats: (role: PanelRole) => Promise<PanelWeekStats>) =>
  (request: FastifyRequest) =>
    getStats(getSessionRole(request));
