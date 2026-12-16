import { useQuery } from '@tanstack/react-query';
import type { PanelRole } from 'shared/panel';
import { STATS_KEY } from '../../../api/panel-query-client';
import { getWeekStats } from '../../../api/stats.api';

export const useWeekStats = (role: PanelRole) =>
  useQuery({ queryKey: [...STATS_KEY, role], queryFn: getWeekStats });
