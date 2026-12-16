import {
  panelDetailSchema,
  panelListSchema,
  panelStatusResultSchema,
  panelTrialsSchema,
  type LeadDecision,
  type LeadStatus,
} from 'shared/panel';
import { api } from './client.api';

const LEADS_ENDPOINT = '/leads';
const TRIALS_ENDPOINT = '/trials';
const leadEndpoint = (id: string, trial: boolean) =>
  `${trial ? TRIALS_ENDPOINT : LEADS_ENDPOINT}/${encodeURIComponent(id)}`;

export const getLeads = async (status?: LeadStatus) => {
  const { data } = await api.get(LEADS_ENDPOINT, { params: { status } });
  return panelListSchema.parse(data);
};

export const getTrials = async () => {
  const { data } = await api.get(TRIALS_ENDPOINT);
  return panelTrialsSchema.parse(data);
};

export const getLead = async (id: string, trial = false) => {
  const { data } = await api.get(leadEndpoint(id, trial));
  return panelDetailSchema.parse(data);
};

export const updateLeadStatus = async (
  id: string,
  status: LeadDecision,
  trial = false,
) => {
  const { data } = await api.patch(`${leadEndpoint(id, trial)}/status`, {
    status,
  });
  return panelStatusResultSchema.parse(data);
};
