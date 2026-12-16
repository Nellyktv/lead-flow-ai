import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStudioConfig } from '../src/business-config.js';
import { createDb } from '../src/db.js';
import { refreshDemoLeads } from './refresh-demo.js';
import { seedDemoLeads } from './seed-demo-leads.js';

vi.mock('./seed-demo-leads.js', () => ({ seedDemoLeads: vi.fn() }));

const NOW = new Date('2026-12-16T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

describe('обновление демо-заявок', () => {
  const config = loadStudioConfig();
  let db: ReturnType<typeof createDb>;

  beforeEach(() => {
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    vi.mocked(seedDemoLeads).mockReset();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.$disconnect();
  });

  it.each([
    ['свежий набор не трогает', 23, false, false],
    ['набор старше суток обновляет', 25, false, true],
    ['пустую базу без разрешения не заполняет', null, false, false],
    ['пустую базу с разрешением заполняет', null, true, true],
  ])('%s', async (_name, ageHours, allowCreate, refreshed) => {
    vi.spyOn(db.lead, 'findFirst').mockImplementation(
      () =>
        Promise.resolve(
          ageHours === null
            ? null
            : { createdAt: new Date(NOW.getTime() - ageHours * HOUR_MS) },
        ) as ReturnType<typeof db.lead.findFirst>,
    );

    await expect(
      refreshDemoLeads(db, config, { allowCreate, now: NOW }),
    ).resolves.toBe(refreshed);
    expect(seedDemoLeads).toHaveBeenCalledTimes(refreshed ? 1 : 0);
    expect(db.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isDemo: true, conversation: { client: { trial: null } } },
      }),
    );
  });
});
