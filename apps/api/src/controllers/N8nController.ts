import type { FastifyReply } from 'fastify';
import type {
  getDueReminders,
  markReminderSent,
} from '../service/reminder-service.js';
import type { getDailyStats } from '../service/stats-service.js';

interface N8nControllerOptions {
  getDue: (leadId?: string) => ReturnType<typeof getDueReminders>;
  markSent: (
    leadId: string,
    ownerOnly: boolean,
  ) => ReturnType<typeof markReminderSent>;
  getStats: (date: string) => ReturnType<typeof getDailyStats>;
}

export const createN8nController = ({
  getDue,
  markSent,
  getStats,
}: N8nControllerOptions) => ({
  due: async (leadId?: string) => ({ items: await getDue(leadId) }),
  sent: async (leadId: string, ownerOnly: boolean, reply: FastifyReply) => {
    const result = await markSent(leadId, ownerOnly);
    if (result === 'not_found')
      return reply.code(404).send({ error: 'not_found' });
    if (result === 'conflict')
      return reply.code(409).send({ error: 'conflict' });
    return reply.code(204).send();
  },
  dailyStats: getStats,
});
