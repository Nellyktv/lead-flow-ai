import { useQuery } from '@tanstack/react-query';
import type { PanelRole } from 'shared/panel';
import { getLead } from '../../../api/leads.api';
import { LEADS_KEY } from '../../../api/panel-query-client';

export const useLead = (role: PanelRole, id?: string) =>
  useQuery({
    queryKey: [...LEADS_KEY, role, 'detail', id],
    queryFn: () => getLead(id ?? ''),
    enabled: Boolean(id),
  });
