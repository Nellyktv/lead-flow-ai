import type { Lead } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEAD } from '../test/conversation-fixture.js';
import { usePanelFixture } from '../test/panel-fixtures.js';

const WEEK_URL = '/stats/week';
const NOW = '2026-12-31T21:15:00.000Z';
const WEEK_START = new Date('2026-12-25T21:00:00.000Z');
const capture = (
  createdAt: string,
  status: Lead['status'],
  isDemo: boolean,
  missing: Lead['missing'] = [],
) => ({
  ...LEAD,
  createdAt: new Date(createdAt),
  status,
  isDemo,
  missing,
});

const LEADS = [
  capture('2026-12-25T20:59:59.999Z', 'rejected', true),
  capture('2026-12-25T21:00:00.000Z', 'taken', true),
  capture('2026-12-25T22:00:00.000Z', 'rejected', false),
  capture('2026-12-31T20:59:59.999Z', 'rejected', true, ['areaM2']),
  capture('2026-12-31T21:00:00.000Z', 'new', true, ['deadline']),
  capture('2026-12-31T21:15:00.001Z', 'new', true),
];

const DATES = [
  '2026-12-26',
  '2026-12-27',
  '2026-12-28',
  '2026-12-29',
  '2026-12-30',
  '2026-12-31',
  '2027-01-01',
];

describe('статистика панели за неделю', () => {
  const panel = usePanelFixture();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
  });

  const getWeek = (headers?: { cookie: string }) =>
    panel.app.inject({ url: WEEK_URL, headers });

  it.each([false, true])(
    'требует действующую сессию (с cookie: %s)',
    async (expired) => {
      const findMany = vi
        .spyOn(panel.db.lead, 'findMany')
        .mockResolvedValue([]);
      const headers = expired
        ? panel.sessionHeaders(await panel.demo())
        : undefined;
      if (expired) vi.setSystemTime(new Date('2027-01-01T21:15:00.000Z'));

      expect((await getWeek(headers)).statusCode).toBe(401);
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      role: 'demo',
      isDemo: true,
      counts: [1, 0, 0, 0, 0, 1, 1],
      total: 3,
      taken: 1,
    },
    {
      role: 'owner',
      isDemo: false,
      counts: [1, 0, 0, 0, 0, 0, 0],
      total: 1,
      taken: 0,
    },
  ] as const)(
    'считает календарные дни Минска и сводку для $role',
    async ({ role, isDemo, counts, total, taken }) => {
      const findMany = vi
        .spyOn(panel.db.lead, 'findMany')
        .mockImplementation(({ where } = {}) => {
          const dates = where?.createdAt;
          if (!dates || typeof dates !== 'object' || dates instanceof Date)
            throw new Error('Запрос не содержит календарного окна');

          return Promise.resolve(
            LEADS.filter(({ createdAt, isDemo }) => {
              if (where?.isDemo !== undefined && where.isDemo !== isDemo)
                return false;
              if (dates.gte instanceof Date && createdAt < dates.gte)
                return false;
              if (dates.lt instanceof Date && createdAt >= dates.lt)
                return false;
              return !(dates.lte instanceof Date) || createdAt <= dates.lte;
            }),
          ) as ReturnType<typeof panel.db.lead.findMany>;
        });
      const session =
        role === 'demo' ? await panel.demo() : await panel.login();
      const response = await getWeek(panel.sessionHeaders(session));

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(findMany).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isDemo,
            createdAt: expect.objectContaining({ gte: WEEK_START }),
          }),
          select: { createdAt: true, status: true, missing: true },
        }),
      );
      expect(response.json()).toEqual({
        days: DATES.map((date, index) => ({ date, count: counts[index] })),
        total,
        taken,
        rejected: 1,
        complete: 1,
      });
    },
  );

  it('возвращает семь нулей для недели без заявок', async () => {
    vi.spyOn(panel.db.lead, 'findMany').mockResolvedValue([]);
    const response = await getWeek(panel.sessionHeaders(await panel.demo()));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      days: DATES.map((date) => ({ date, count: 0 })),
      total: 0,
      taken: 0,
      rejected: 0,
      complete: 0,
    });
  });

  it('возвращает безопасный ответ при сбое чтения', async () => {
    vi.spyOn(panel.db.lead, 'findMany').mockRejectedValue(
      new Error('test database detail'),
    );
    const response = await getWeek(panel.sessionHeaders(await panel.demo()));

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'unavailable' });
  });
});
