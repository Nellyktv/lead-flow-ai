import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiError, LEAD, renderApp, resetPanelMocks } from './test/panel';
import { getSession, loginTrial } from './api/auth.api';
import { api } from './api/client.api';
import { getLead, getTrials, updateLeadStatus } from './api/leads.api';

const TRIAL_URL = `https://t.me/TrialTestBot?start=trial_${'x'.repeat(32)}`;
const EMPTY_TRIALS = { url: null, connected: false, items: [] };
const TRIAL_LEAD = {
  ...LEAD,
  id: 'c000000000000000000000002',
  fields: { service: 'Ремонт прихожей' },
};

beforeEach(async () => {
  resetPanelMocks();
  const auth =
    await vi.importActual<typeof import('./api/auth.api')>('./api/auth.api');
  const leads =
    await vi.importActual<typeof import('./api/leads.api')>('./api/leads.api');
  vi.mocked(loginTrial).mockImplementation(auth.loginTrial);
  vi.mocked(getLead).mockImplementation(leads.getLead);
  vi.mocked(getTrials).mockImplementation(leads.getTrials);
  vi.mocked(updateLeadStatus).mockImplementation(leads.updateLeadStatus);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('открывает личное демо и показывает одноразовую ссылку на Telegram', async () => {
  vi.mocked(getSession)
    .mockRejectedValueOnce(apiError(401))
    .mockResolvedValue({ role: 'demo' });
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { role: 'demo' },
  });
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { ...EMPTY_TRIALS, url: TRIAL_URL },
  });
  const { user } = renderApp('/login');

  await user.click(
    await screen.findByRole('button', { name: 'Создать тестовую заявку' }),
  );
  expect(post).toHaveBeenCalledWith('/auth/trial');
  const link = await screen.findByRole('link', { name: 'Открыть Telegram' });
  expect(link).toHaveAttribute('href', TRIAL_URL);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noreferrer');
});

it('получает ссылку после запуска личного демо из учебной панели', async () => {
  vi.mocked(getSession).mockResolvedValue({ role: 'demo' });
  const get = vi.spyOn(api, 'get').mockResolvedValue({ data: EMPTY_TRIALS });
  vi.spyOn(api, 'post').mockImplementation(async () => {
    get.mockResolvedValue({ data: { ...EMPTY_TRIALS, url: TRIAL_URL } });
    return { data: { role: 'demo' } };
  });
  const { user } = renderApp('/leads');

  await user.click(
    await screen.findByRole('button', { name: 'Создать тестовую заявку' }),
  );
  expect(
    await screen.findByRole('link', { name: 'Открыть Telegram' }),
  ).toHaveAttribute('href', TRIAL_URL);
});

it.each(['demo', 'owner'] as const)(
  'показывает заявку после автоматического обновления (%s)',
  async (role) => {
    vi.mocked(getSession).mockResolvedValue({ role });
    const connected = role === 'demo';
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: { ...EMPTY_TRIALS, connected },
    });
    renderApp('/leads');

    await waitFor(() => expect(get).toHaveBeenCalledWith('/trials'));
    if (connected)
      expect(await screen.findByText('Ожидаем тестовую заявку')).toBeVisible();
    get.mockResolvedValue({
      data: { ...EMPTY_TRIALS, connected, items: [TRIAL_LEAD] },
    });
    expect(
      await screen.findByText(
        TRIAL_LEAD.fields.service,
        {},
        { timeout: 7_000 },
      ),
    ).toBeVisible();
  },
  8_000,
);

it('показывает две заявки одного посетителя и открывает каждую карточку', async () => {
  vi.mocked(getSession).mockResolvedValue({ role: 'demo' });
  const items = [TRIAL_LEAD, LEAD];
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/trials')
      return { data: { ...EMPTY_TRIALS, connected: true, items } };

    const lead = items.find(({ id }) => path === `/trials/${id}`);
    if (!lead) throw new Error('Неожиданный запрос карточки');
    return { data: { lead, messages: [] } };
  });
  const { user } = renderApp('/leads');
  const panel = await screen.findByRole('region', {
    name: 'Мои тестовые заявки',
  });
  expect(await within(panel).findAllByRole('link')).toHaveLength(items.length);

  for (const { id, fields } of items) {
    const path = `/trials/${id}`;
    const link = await screen.findByRole('link', {
      name: new RegExp(fields.service, 'u'),
    });
    expect(link).toHaveAttribute('href', path);
    await user.click(link);

    expect(
      await screen.findByRole('heading', { name: fields.service }),
    ).toBeVisible();
    expect(get).toHaveBeenCalledWith(path);
    await user.click(screen.getByRole('link', { name: 'К списку заявок' }));
  }
});

it('разрешает демосессии менять статус личной заявки через отдельный маршрут', async () => {
  vi.mocked(getSession).mockResolvedValue({ role: 'demo' });
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    data: { lead: TRIAL_LEAD, messages: [] },
  });
  const patch = vi.spyOn(api, 'patch').mockImplementation(async () => {
    const lead = { ...TRIAL_LEAD, status: 'taken' };
    get.mockResolvedValue({ data: { lead, messages: [] } });
    return { data: { lead } };
  });
  const { user } = renderApp(`/trials/${TRIAL_LEAD.id}`);

  await user.click(
    await screen.findByRole('button', { name: 'Взять в работу' }),
  );
  expect(patch).toHaveBeenCalledWith(`/trials/${TRIAL_LEAD.id}/status`, {
    status: 'taken',
  });
  expect(await screen.findByText('В работе')).toBeVisible();
});
