import { panelWeekStatsSchema } from 'shared/panel';
import { api } from './client.api';

export const getWeekStats = async () => {
  const { data } = await api.get('/stats/week');
  return panelWeekStatsSchema.parse(data);
};
