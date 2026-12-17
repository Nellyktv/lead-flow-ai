import type { Prisma, PrismaClient } from '@prisma/client';
import {
  estimate,
  isWorkingTime,
  LEAD_STATUSES,
  leadFieldsSchema,
} from 'shared';
import { describe, expect, it, vi } from 'vitest';
import { checkReply, clientAreas } from '../src/agent/check-reply.js';
import { getLeadReply } from '../src/i18n/replies.js';
import ru from '../src/i18n/ru.json' with { type: 'json' };
import { botTestConfig as config } from '../src/test/bot-fixtures.js';
import { buildDemoLeads } from './demo-data.js';
import { seedDemoLeads } from './seed-demo-leads.js';

const NOW = new Date('2026-12-31T21:15:00.000Z');
const LEAD_COUNT = 30;
const DAY_COUNT = 7;
const MIN_MESSAGES = 2;
const MAX_MESSAGES = 8;
const PHONE = /^\+375 00 000-00-\d{2}$/u;
const PHONE_LIKE = /\+?\d(?:[ ().-]*\d){6,}/gu;
const SEED_INVITE_ID = 'test-seed-invite';
const SEED_CLIENT_ID = 'test-seed-client';

const createSeedFixture = () => {
  const stored = [{ isDemo: false }];
  const deleteLeads = vi.fn(async ({ where }: Prisma.LeadDeleteManyArgs) => {
    const kept = stored.filter(
      ({ isDemo }) => where?.isDemo !== undefined && where.isDemo !== isDemo,
    );
    stored.splice(0, stored.length, ...kept);
    return { count: LEAD_COUNT };
  });
  const createClient = vi.fn(async ({ data }: Prisma.ClientCreateArgs) => {
    const created = data.conversations?.create;
    const lead = (Array.isArray(created) ? created[0] : created)?.lead?.create;
    if (!lead) throw new Error('Тест ожидал заявку во вложенной записи');
    stored.push({ isDemo: lead.isDemo === true });
  });
  const tx = {
    invite: { upsert: vi.fn().mockResolvedValue({ id: SEED_INVITE_ID }) },
    client: {
      create: createClient,
      findMany: vi.fn().mockResolvedValue([{ id: SEED_CLIENT_ID }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    conversation: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    message: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
    lead: { deleteMany: deleteLeads },
  };
  const transaction = vi.fn((run: (client: typeof tx) => unknown) => run(tx));
  const db = { $transaction: transaction } as unknown as PrismaClient;
  return { db, transaction, tx, stored };
};

describe('демо-данные', () => {
  const buildLeads = () => buildDemoLeads(config, NOW);

  it('распределяет 30 заявок по семи местным дням, услугам и статусам', () => {
    const leads = buildLeads();
    const localDate = new Intl.DateTimeFormat('sv-SE', {
      timeZone: config.workingHours.timezone,
      dateStyle: 'short',
    });
    const dates = [
      ...new Set(leads.map(({ createdAt }) => localDate.format(createdAt))),
    ].sort();

    expect(leads).toHaveLength(LEAD_COUNT);
    expect(dates).toHaveLength(DAY_COUNT);
    expect(dates[0]).toBe('2026-12-26');
    expect(dates.at(-1)).toBe('2027-01-01');
    expect(
      leads.every(({ createdAt, isDemo }) => isDemo && createdAt <= NOW),
    ).toBe(true);
    expect(new Set(leads.map(({ status }) => status))).toEqual(
      new Set(LEAD_STATUSES),
    );
    expect(new Set(leads.map(({ fields }) => fields.service))).toEqual(
      new Set(config.services.map(({ key }) => key)),
    );
  });

  it('хранит короткие переписки, вымышленные телефоны и согласованные недостающие поля', () => {
    const leads = buildLeads();
    expect(leads.some(({ missing }) => missing.length === 0)).toBe(true);
    expect(leads.some(({ missing }) => missing.length > 0)).toBe(true);
    expect(leads.some(({ fields }) => fields.phone)).toBe(true);

    for (const { fields, missing, messages } of leads) {
      expect(leadFieldsSchema.safeParse(fields).success).toBe(true);
      expect([...missing].sort()).toEqual(
        config.requiredFields
          .filter((field) => fields[field] === undefined)
          .sort(),
      );
      if (fields.phone) expect(fields.phone).toMatch(PHONE);
      expect(messages.length).toBeGreaterThanOrEqual(MIN_MESSAGES);
      expect(messages.length).toBeLessThanOrEqual(MAX_MESSAGES);
      expect(new Set(messages.map(({ from }) => from))).toEqual(
        new Set(['client', 'studio']),
      );
      for (const { text, createdAt } of messages) {
        expect(text.trim()).not.toBe('');
        expect(createdAt <= NOW).toBe(true);
        for (const phone of text.match(PHONE_LIKE) ?? []) {
          expect(phone).toMatch(PHONE);
        }
      }
    }
  });

  it('использует оценки из прайса, гарантию из FAQ и подтверждения API', () => {
    let estimated = 0;
    for (const { fields, messages, missing, createdAt } of buildLeads()) {
      const accepted = messages.find(
        ({ text }) => text === getLeadReply(config, fields, missing),
      );
      expect(accepted?.createdAt).toEqual(createdAt);

      const answer = messages.find(
        ({ from, text }) => from === 'studio' && text.includes('₽'),
      );
      if (!answer) continue;
      const first = messages[0].text;
      const result = estimate(config, fields.service ?? '', fields.areaM2 ?? 0);
      if (!result) throw new Error('Тест ожидал оценку ремонта');
      expect(clientAreas([first])).toContain(fields.areaM2);
      expect(answer.text).toBe(
        `От ${result.priceMin} до ${result.priceMax} ₽.`,
      );
      expect(checkReply(answer.text, config, [first], [result])).toBe(
        answer.text,
      );
      estimated += 1;
    }
    expect(estimated).toBeGreaterThanOrEqual(3);
    const warranty = config.faq.find(({ question }) =>
      /гаранти/iu.test(question),
    );
    expect(warranty).toBeDefined();
    expect(
      buildLeads().some(({ messages }) =>
        messages.some(
          ({ from, text }) => from === 'studio' && text === warranty?.answer,
        ),
      ),
    ).toBe(true);
  });

  it('показывает уточнения, вечернюю заявку и разный ритм переписки', () => {
    const leads = buildLeads();
    const questions = [ru.demo.clarifyArea, ru.demo.clarifyDeadline];
    const clarified = leads.filter(
      ({ missing, messages }) =>
        missing.length > 0 &&
        messages.some(
          ({ from, text }) => from === 'studio' && questions.includes(text),
        ),
    );
    expect(clarified.length).toBeGreaterThanOrEqual(2);
    expect(clarified.length).toBeLessThanOrEqual(3);
    const evening = leads.find(({ messages }) =>
      messages[0].text.startsWith('Добрый вечер'),
    );
    expect(evening).toBeDefined();
    if (!evening) return;
    expect(isWorkingTime(evening.createdAt, config.workingHours)).toBe(false);
    expect(evening.messages[1].text).toContain(
      'Менеджер ответит в рабочее время',
    );
    expect(new Set(leads.map(({ messages }) => messages.length))).toEqual(
      new Set([2, 4, 6, 8]),
    );
    const intervals = leads.map(
      ({ messages }) =>
        messages[1].createdAt.getTime() - messages[0].createdAt.getTime(),
    );
    expect(new Set(intervals).size).toBeGreaterThan(1);
  });

  it('при повторе транзакции сохраняет обычные заявки и заменяет демо-набор', async () => {
    const leads = buildLeads();
    const { db, stored, transaction, tx } = createSeedFixture();

    await seedDemoLeads(db, leads);
    await seedDemoLeads(db, leads);

    expect(transaction).toHaveBeenCalledTimes(2);
    const where = {
      isDemo: true,
      conversation: { clientId: { in: [SEED_CLIENT_ID] } },
    };
    expect(tx.lead.deleteMany.mock.calls).toEqual([[{ where }], [{ where }]]);
    expect(tx.client.create).toHaveBeenCalledTimes(LEAD_COUNT * 2);
    expect(stored.filter(({ isDemo }) => !isDemo)).toHaveLength(1);
    expect(stored.filter(({ isDemo }) => isDemo)).toHaveLength(LEAD_COUNT);
  });

  it('ограничивает удаление переписки и клиентов данными сида', async () => {
    const { db, tx } = createSeedFixture();
    const ids = { in: [SEED_CLIENT_ID] };

    await seedDemoLeads(db, buildLeads());

    expect(tx.client.findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        inviteId: SEED_INVITE_ID,
        conversations: { some: { lead: { isDemo: true } } },
      },
      select: { id: true },
    });
    expect(tx.message.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { conversation: { clientId: ids, lead: { isDemo: true } } },
    });
    expect(tx.conversation.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { clientId: ids, lead: null },
    });
    expect(tx.client.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: ids, conversations: { none: {} } },
    });
  });

  it('возвращает ошибку записи, чтобы транзакция откатила замену', async () => {
    const { db, transaction, tx } = createSeedFixture();
    const failure = new Error('test write failure');
    tx.client.create.mockRejectedValueOnce(failure);

    await expect(seedDemoLeads(db, buildLeads())).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.client.create).toHaveBeenCalledTimes(1);
  });
});
