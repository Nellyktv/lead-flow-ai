import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, renderApp, resetPanelMocks } from './test/panel';
import { getSession } from './api/auth.api';
import { api } from './api/client.api';
import { SESSION_CHANGE_KEY } from './features/auth/session-sync';

const STATS_PATH = '/stats';
const WEEK_ENDPOINT = '/stats/week';
const DAYS = [
  { date: '2026-12-26', count: 4 },
  { date: '2026-12-27', count: 0 },
  { date: '2026-12-28', count: 1 },
  { date: '2026-12-29', count: 2 },
  { date: '2026-12-30', count: 0 },
  { date: '2026-12-31', count: 3 },
  { date: '2027-01-01', count: 5 },
];
const WEEK = { days: DAYS, total: 15, taken: 6, rejected: 3, complete: 11 };
const EMPTY_WEEK = {
  days: DAYS.map(({ date }) => ({ date, count: 0 })),
  total: 0,
  taken: 0,
  rejected: 0,
  complete: 0,
};

beforeEach(resetPanelMocks);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('статистика панели', () => {
  it.each(['demo', 'owner'] as const)(
    'открывает из панели и подписывает все точки (%s)',
    async (role) => {
      vi.mocked(getSession).mockResolvedValue({ role });
      const fetchWeek = vi.spyOn(api, 'get').mockResolvedValue({ data: WEEK });
      const { user } = renderApp('/leads');

      await user.click(
        await screen.findByRole('link', { name: /статистика/iu }),
      );
      expect(window.location.pathname).toBe(STATS_PATH);
      const chart = await screen.findByRole('img');

      expect(fetchWeek).toHaveBeenCalledExactlyOnceWith(WEEK_ENDPOINT);
      expect(chart).toHaveAttribute('aria-label');
      for (const { date, count } of DAYS) {
        const [, month, day] = date.split('-');
        const label = `${day}.${month}`;
        expect(within(chart).getByText(label)).toBeVisible();
        expect(chart).toHaveAccessibleName(
          new RegExp(`${day}\\.${month}\\D+${count}(?!\\d)`, 'u'),
        );
      }
      expect(screen.queryByText('Количество заявок')).not.toBeInTheDocument();
      expect(screen.queryByText('Дата')).not.toBeInTheDocument();
      expect(screen.getByText('Всего').parentElement).toHaveTextContent('15');
      expect(screen.getByText('В работе').parentElement).toHaveTextContent('6');
      expect(screen.getByText('Отклонено').parentElement).toHaveTextContent(
        '3',
      );
      expect(screen.getByText(/полных заявок 11 из 15/i)).toBeVisible();
      expect(screen.getByText(/40\s*%/u)).toBeVisible();
    },
  );

  it('показывает ожидание, ошибку и восстановление для пустой недели', async () => {
    let rejectWeek: (reason: unknown) => void = () => {};
    const fetchWeek = vi
      .spyOn(api, 'get')
      .mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          rejectWeek = reject;
        }),
      )
      .mockResolvedValueOnce({ data: EMPTY_WEEK });
    const { user } = renderApp(STATS_PATH);

    await vi.waitFor(() => expect(fetchWeek).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('status')).toHaveTextContent('Загружаем');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    rejectWeek(apiError(500));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /не удалось загрузить статистику/iu,
    );
    await user.click(screen.getByRole('button', { name: 'Повторить' }));

    const chart = await screen.findByRole('img');
    expect(chart).toHaveAccessibleName(/26\.12\D+0(?!\d)/u);
    expect(chart).toHaveAccessibleName(/01\.01\D+0(?!\d)/u);
    expect(screen.getByText(/полных заявок 0 из 0/i)).toBeVisible();
    expect(screen.getByText(/0\s*%/u)).toBeVisible();
    expect(fetchWeek).toHaveBeenCalledTimes(2);
  });

  it('возвращает на вход, если запрос статистики получил 401', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(apiError(401));
    renderApp(STATS_PATH);

    expect(await screen.findByLabelText('Пароль')).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('заменяет числа владелицы демо-данными при смене сессии из другой вкладки', async () => {
    const fetchWeek = vi
      .spyOn(api, 'get')
      .mockResolvedValueOnce({ data: WEEK });
    renderApp(STATS_PATH);
    expect(await screen.findByRole('img')).toHaveAccessibleName(
      /26\.12\D+4(?!\d)/u,
    );

    let resolveSession: (session: { role: 'demo' }) => void = () => {};
    vi.mocked(getSession).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );
    fetchWeek.mockResolvedValueOnce({ data: EMPTY_WEEK });
    fireEvent(
      window,
      new StorageEvent('storage', {
        key: SESSION_CHANGE_KEY,
        newValue: 'true',
      }),
    );

    try {
      expect(await screen.findByRole('status')).toBeVisible();
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    } finally {
      resolveSession({ role: 'demo' });
    }

    expect(await screen.findByRole('img')).toHaveAccessibleName(
      /26\.12\D+0(?!\d)/u,
    );
    expect(fetchWeek).toHaveBeenCalledTimes(2);
  });
});
