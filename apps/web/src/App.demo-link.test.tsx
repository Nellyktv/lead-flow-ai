import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiError, LEAD, resetPanelMocks } from './test/panel';
import { App } from './App';
import { getSession, loginDemo } from './api/auth.api';
import { getLeads, getTrials } from './api/leads.api';

const DEMO_PATH = '/leads?demo=1';
const PERSONAL_LEAD = {
  ...LEAD,
  id: 'c000000000000000000000003',
  fields: { service: 'Ремонт прихожей' },
};

const renderDemoLink = (path = DEMO_PATH) => {
  window.history.replaceState(null, '', path);
  return render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
};

beforeEach(resetPanelMocks);
afterEach(cleanup);

it('входит в демо один раз в Strict Mode и удаляет только параметр demo', async () => {
  vi.mocked(getSession).mockRejectedValue(apiError(401));
  vi.mocked(loginDemo).mockResolvedValue({ role: 'demo' });
  vi.mocked(getLeads).mockResolvedValue({ items: [LEAD] });
  const historyLength = window.history.length;
  renderDemoLink(`${DEMO_PATH}&from=portfolio#examples`);

  expect(await screen.findByText(LEAD.fields.service)).toBeVisible();
  expect(loginDemo).toHaveBeenCalledOnce();
  expect(window.location.pathname).toBe('/leads');
  expect(window.location.search).toBe('?from=portfolio');
  expect(window.location.hash).toBe('#examples');
  expect(window.history.length).toBe(historyLength);
  expect(screen.queryByLabelText('Пароль')).not.toBeInTheDocument();
});

it.each(['owner', 'demo'] as const)(
  'ждёт проверки сессии и сохраняет существующую сессию %s',
  async (role) => {
    let resolveSession!: (session: { role: typeof role }) => void;
    vi.mocked(getSession).mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );
    if (role === 'demo') {
      vi.mocked(getTrials).mockResolvedValue({
        url: null,
        connected: true,
        items: [PERSONAL_LEAD],
      });
    } else {
      vi.mocked(getLeads).mockResolvedValue({
        items: [{ ...PERSONAL_LEAD, isDemo: false }],
      });
    }

    renderDemoLink();
    expect(await screen.findByRole('status')).toBeVisible();
    expect(loginDemo).not.toHaveBeenCalled();

    await act(async () => resolveSession({ role }));
    expect(await screen.findByText(PERSONAL_LEAD.fields.service)).toBeVisible();
    expect(loginDemo).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  },
);

it('после ошибки показывает вход с объяснением и не повторяет запрос', async () => {
  vi.mocked(getSession).mockRejectedValue(apiError(401));
  vi.mocked(loginDemo).mockRejectedValue(apiError(503));
  renderDemoLink();

  expect(await screen.findByLabelText('Пароль')).toBeVisible();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Не удалось открыть демо-панель. Попробуйте ещё раз.',
  );
  expect(loginDemo).toHaveBeenCalledOnce();
  expect(window.location.pathname).toBe('/login');
  expect(window.location.search).toBe('');
});

it.each(['/leads?demo=true', '/leads?demo=1&demo=0', '/login?demo=1'])(
  'игнорирует подмену параметра в адресе %s',
  async (path) => {
    vi.mocked(getSession).mockRejectedValue(apiError(401));
    renderDemoLink(path);

    expect(await screen.findByLabelText('Пароль')).toBeVisible();
    expect(loginDemo).not.toHaveBeenCalled();
  },
);

it('не создаёт демосессию, если сервер не подтвердил отсутствие сессии', async () => {
  vi.mocked(getSession).mockRejectedValue(apiError(503));
  renderDemoLink();

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Не удалось открыть демо-панель. Попробуйте ещё раз.',
  );
  expect(screen.getByLabelText('Пароль')).toBeVisible();
  expect(window.location.pathname).toBe('/login');
  expect(window.location.search).toBe('');
  expect(loginDemo).not.toHaveBeenCalled();
});
