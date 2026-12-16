import { useQuery } from '@tanstack/react-query';
import type { LeadStatus, PanelRole } from 'shared/panel';
import { getLeads } from '../../../api/leads.api';
import { LEADS_KEY } from '../../../api/panel-query-client';

export const useLeads = (role: PanelRole, status?: LeadStatus) =>
  useQuery({
    queryKey: [...LEADS_KEY, role, 'list', status],
    queryFn: () => getLeads(status),
  });
