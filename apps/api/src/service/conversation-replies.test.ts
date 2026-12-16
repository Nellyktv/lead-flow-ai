import { collectAllowedNumbers, findUnknownNumbers } from 'shared';
import { describe, expect, it } from 'vitest';
import { checkReply } from '../agent/check-reply.js';
import { LlmUnavailableError } from '../integrations/llm/index.js';
import { botTestConfig, testTool } from '../test/bot-fixtures.js';
import {
  LEAD,
  MESSAGE,
  useConversationFixture,
} from '../test/conversation-fixture.js';

const SERVICE = {
  ...botTestConfig.services[0],
  title: 'Ремонт ванной комнаты',
};
const CONFIG = {
  ...botTestConfig,
  services: [SERVICE, botTestConfig.services[1]],
  workingHours: { start: '08:30', end: '18:45', timezone: 'Europe/Riga' },
};

describe('ответы по заявке', () => {
  const fixture = useConversationFixture(CONFIG);

  it.each(['к 15 марта', 'через 3 недели'])(
    'подтверждает поля заявки и рабочие часы при желаемом сроке %s',
    async (deadline) => {
      const fields = { service: SERVICE.key, areaM2: 37, deadline };
      const text = `Нужна ванная ${fields.areaM2} м² ${fields.deadline}`;
      fixture.chat.mockResolvedValueOnce(
        testTool('save_lead', {
          fields,
          missing: [],
          reply: 'Спасибо.',
        }),
      );

      const { leadId, reply } = await fixture.handleMessage({
        ...MESSAGE,
        text,
      });

      expect(leadId).toBe(LEAD.id);
      expect(reply).toContain(
        `Спасибо, передали заявку: ремонт ванной комнаты, ${fields.areaM2} м², ${fields.deadline}.`,
      );
      expect(reply).toContain('с 8:30 до 18:45');
      expect(reply).not.toContain(CONFIG.workingHours.timezone);
      expect(reply).toMatch(/менеджер ответит.*рабоч/isu);
      expect(
        findUnknownNumbers(reply, collectAllowedNumbers(CONFIG, [text], [])),
      ).toEqual([]);
      if (deadline === 'к 15 марта')
        expect(checkReply(reply, CONFIG, [text])).toBe(reply);
      expect(fixture.db.lead.create).toHaveBeenCalledWith({
        data: {
          conversationId: LEAD.conversationId,
          fields,
          missing: [],
          outbox: { create: {} },
        },
      });
      expect(fixture.storedMessages.at(-1)).toMatchObject({
        from: 'studio',
        text: reply,
      });
    },
  );

  it('при сбое модели предлагает услуги из текущего конфига', async () => {
    fixture.chat.mockRejectedValueOnce(new LlmUnavailableError('timeout'));

    const { leadId, reply } = await fixture.handleMessage(MESSAGE);

    expect(leadId).toBeNull();
    for (const { title } of CONFIG.services) expect(reply).toContain(title);
  });

  it.each([
    ['к 27 апреля', ''],
    ['ремонт за 99 999 ₽', ''],
    ['ремонт за 99 999 ₽', 'ремонт за 99 999 ₽'],
    ['гарантия 27 лет', 'гарантия 27 лет'],
  ])(
    'не переносит в заявку и ответ неподтверждённый срок %s при сообщении с %j',
    async (deadline, clientPhrase) => {
      fixture.chat.mockResolvedValueOnce(
        testTool('save_lead', {
          fields: { service: SERVICE.key, areaM2: 37, deadline },
          missing: [],
          reply: 'Спасибо.',
        }),
      );

      const { leadId, reply } = await fixture.handleMessage({
        ...MESSAGE,
        text: ['Нужна ванная 37 м²', clientPhrase].filter(Boolean).join(', '),
      });

      expect(leadId).toBe(LEAD.id);
      expect(reply).not.toContain(deadline);
      expect(fixture.db.lead.create).toHaveBeenCalledWith({
        data: {
          conversationId: LEAD.conversationId,
          fields: { service: SERVICE.key, areaM2: 37 },
          missing: ['deadline'],
          outbox: { create: {} },
        },
      });
    },
  );

  it.each([
    [
      { service: SERVICE.key },
      'Хочу обновить ванную',
      [/площад/iu, /срок/iu],
      [/вид ремонта/iu],
    ],
    [
      { deadline: 'к марту' },
      'Нужен ремонт к марту',
      [/вид ремонта/iu, /площад/iu],
      [/желаемый срок/iu],
    ],
  ] as const)(
    'сообщает о передаче заявки и перечисляет только недостающие поля (%j)',
    async (fields, text, missing, present) => {
      fixture.chat.mockResolvedValueOnce(
        testTool('save_lead', {
          fields,
          missing: [],
          reply: 'Спасибо.',
        }),
      );

      const { leadId, reply } = await fixture.handleMessage({
        ...MESSAGE,
        text,
      });

      expect(leadId).toBe(LEAD.id);
      expect(reply).toMatch(/заявку.*передали|передали.*заявку/isu);
      for (const label of missing) expect(reply).toMatch(label);
      for (const label of present) expect(reply).not.toMatch(label);
    },
  );
});
