import {
  panelDetailSchema,
  panelListSchema,
  panelStatusResultSchema,
  type LeadDecision,
  type LeadStatus,
} from 'shared/panel';
import { api } from './client.api';

const LEADS_ENDPOINT = '/leads';
const leadEndpoint = (id: string) =>
  `${LEADS_ENDPOINT}/${encodeURIComponent(id)}`;

export const getLeads = async (status?: LeadStatus) => {
  const { data } = await api.get(LEADS_ENDPOINT, { params: { status } });
  return panelListSchema.parse(data);
};

export const getLead = async (id: string) => {
  const { data } = await api.get(leadEndpoint(id));
  return panelDetailSchema.parse(data);
};

export const updateLeadStatus = async (id: string, status: LeadDecision) => {
  const { data } = await api.patch(`${leadEndpoint(id)}/status`, { status });
  return panelStatusResultSchema.parse(data);
};
