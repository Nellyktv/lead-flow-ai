import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { App } from '../App';
import { getSession } from '../api/auth.api';
import { getLead, getLeads, getTrials } from '../api/leads.api';

vi.mock('../api/auth.api', () => ({
  getSession: vi.fn(),
  login: vi.fn(),
  loginDemo: vi.fn(),
  loginTrial: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('../api/leads.api', () => ({
  getLead: vi.fn(),
  getLeads: vi.fn(),
  getTrials: vi.fn(),
  updateLeadStatus: vi.fn(),
}));

export const CREATED_AT = '2026-12-11T09:00:00.000Z';
export const LEAD = {
  id: 'c000000000000000000000001',
  fields: { service: 'Ремонт кухни' },
  missing: [],
  status: 'new' as const,
  isDemo: true,
  createdAt: CREATED_AT,
  firstMessage: null,
};

export const apiError = (status: number) => ({
  isAxiosError: true,
  response: { status },
});

export const renderApp = (path: string) => {
  window.history.replaceState(null, '', path);
  const user = userEvent.setup();
  const view = render(<App />);
  return { user, ...view };
};

export const resetPanelMocks = () => {
  vi.resetAllMocks();
  vi.mocked(getSession).mockResolvedValue({ role: 'owner' });
  vi.mocked(getLeads).mockResolvedValue({ items: [] });
  vi.mocked(getTrials).mockResolvedValue({
    url: null,
    connected: false,
    items: [],
  });
  vi.mocked(getLead).mockResolvedValue({
    lead: LEAD,
    messages: [],
  });
};
