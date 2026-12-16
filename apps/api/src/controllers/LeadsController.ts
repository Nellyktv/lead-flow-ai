import type { FastifyReply } from 'fastify';
import type { LeadDecision, LeadStatus, PanelRole } from 'shared';
import type { changeStatus } from '../service/lead-service.js';
import type { getLead, getLeads } from '../service/panel-leads-service.js';

interface LeadsService {
  getLeads: (
    role: PanelRole,
    status?: LeadStatus,
  ) => ReturnType<typeof getLeads>;
  getLead: (role: PanelRole, id: string) => ReturnType<typeof getLead>;
  changeStatus: (
    id: string,
    status: LeadDecision,
  ) => ReturnType<typeof changeStatus>;
}

export const notFound = (reply: FastifyReply) =>
  reply.code(404).send({ error: 'not_found' });

export const createLeadsController = (leads: LeadsService) => ({
  list: leads.getLeads,
  detail: async (role: PanelRole, id: string, reply: FastifyReply) =>
    (await leads.getLead(role, id)) ?? notFound(reply),
  changeStatus: async (
    id: string,
    status: LeadDecision,
    reply: FastifyReply,
  ) => {
    const result = await leads.changeStatus(id, status);
    if (!result) return notFound(reply);
    if ('status' in result) return reply.code(409).send(result);
    return result;
  },
});
