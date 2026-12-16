import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LEAD, renderApp, resetPanelMocks } from './test/panel';
import { getSession } from './api/auth.api';
import { getLeads } from './api/leads.api';
import { SESSION_CHANGE_KEY } from './features/auth/session-sync';

beforeEach(resetPanelMocks);
afterEach(cleanup);

it('убирает данные владелицы при смене роли из другой вкладки', async () => {
  const ownerOnlyTitle = 'Демонстрационная заявка для проверки доступа';
  const ownerLead = {
    ...LEAD,
    isDemo: false,
    fields: { service: ownerOnlyTitle },
  };
  vi.mocked(getLeads).mockResolvedValue({ items: [ownerLead] });
  renderApp('/leads');

  expect(await screen.findByText(ownerOnlyTitle)).toBeVisible();

  let resolveSession: (session: { role: 'demo' }) => void = () => {};
  vi.mocked(getSession).mockReturnValue(
    new Promise((resolve) => {
      resolveSession = resolve;
    }),
  );
  vi.mocked(getLeads).mockResolvedValue({ items: [LEAD] });

  fireEvent(
    window,
    new StorageEvent('storage', {
      key: SESSION_CHANGE_KEY,
      newValue: 'true',
    }),
  );

  try {
    expect(await screen.findByRole('status')).toBeVisible();
    expect(screen.queryByText(ownerOnlyTitle)).not.toBeInTheDocument();
  } finally {
    resolveSession({ role: 'demo' });
  }

  expect(await screen.findByText(LEAD.fields.service)).toBeVisible();
  expect(screen.queryByText(ownerOnlyTitle)).not.toBeInTheDocument();
});
