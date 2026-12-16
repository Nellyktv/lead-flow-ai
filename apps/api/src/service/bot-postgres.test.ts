import { expect, it, vi } from 'vitest';
import { botReplies, DAILY_MESSAGE_LIMIT } from 'shared';
import { getLeadReply, getSafeReply } from '../i18n/replies.js';
import ru from '../i18n/ru.json' with { type: 'json' };
import { LlmUnavailableError } from '../integrations/llm/index.js';
import {
  botTestConfig,
  TEST_LEAD_FIELDS,
  TEST_LEAD_TEXT,
  TEST_SAVE_LEAD,
  testTool,
} from '../test/bot-fixtures.js';
import {
  createDeferred,
  describePostgres,
  testTelegramId,
  testUpdateId,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';
import { createConversationService } from './conversation-service.js';
import * as leadService from './lead-service.js';

const LEAD_REPLY = getLeadReply(botTestConfig, TEST_LEAD_FIELDS, []);

const FAQ_TEXT = 'Уточните вопрос, пожалуйста.';
const FAQ_REPLY = testTool('answer_faq', { reply: FAQ_TEXT });

describePostgres('заявки бота в PostgreSQL', () => {
  const fixture = useBotPostgres();
  const { allowClient, chat, getDailyUsage, getLeads, getMessages, send } =
    fixture;

  it('до /start не сохраняет сообщение и не вызывает модель', async () => {
    const response = await send(TEST_LEAD_TEXT);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      reply: botReplies.startRequired,
      leadId: null,
      ownerCard: null,
    });
    expect(chat).not.toHaveBeenCalled();
    expect(await getMessages()).toEqual([]);
    expect(
      await fixture.db.client.findUnique({
        where: { telegramId: fixture.telegramId },
      }),
    ).toBeNull();
  });

  it.each(['с кодом', 'без кода'])(
    'после старта %s сохраняет только первые двадцать сообщений за день',
    async (mode) => {
      if (mode === 'с кодом') await allowClient();
      else expect((await fixture.start()).json()).toEqual({ ok: true });
      chat.mockResolvedValue(FAQ_REPLY);
      const text = 'Есть ли свободное время?';
      for (let index = 0; index < DAILY_MESSAGE_LIMIT - 1; index += 1) {
        expect((await send(text)).json()).toEqual({
          leadId: null,
          ownerCard: null,
          reply: FAQ_TEXT,
        });
      }

      const responses = await Promise.all(
        Array.from({ length: 5 }, () => send(text)),
      );
      const replies = responses.map(
        (response) => response.json<{ reply: string }>().reply,
      );
      expect(
        replies.filter((reply) => reply === ru.dailyLimitReply),
      ).toHaveLength(4);
      expect((await fixture.start()).json()).toEqual({ ok: true });
      expect((await send(text)).json()).toMatchObject({
        reply: ru.dailyLimitReply,
      });
      expect(chat).toHaveBeenCalledTimes(DAILY_MESSAGE_LIMIT);
      expect(
        (await getMessages()).filter(({ from }) => from === 'client'),
      ).toHaveLength(DAILY_MESSAGE_LIMIT);
      expect(await getDailyUsage()).toEqual([{ count: DAILY_MESSAGE_LIMIT }]);
    },
  );

  it('пишет сообщение до модели, сохраняет проверенную заявку и добавляет дополнение', async () => {
    await allowClient();
    let storedTexts: string[] = [];
    const question = 'Какая площадь санузла?';
    chat.mockResolvedValueOnce(testTool('ask_clarification', { question }));
    chat.mockImplementationOnce(async () => {
      storedTexts = (await getMessages()).map(({ text }) => text);
      return TEST_SAVE_LEAD;
    });
    const firstText = 'Нужен ремонт санузла к марту';
    const secondText = 'Площадь 5 м²';
    expect((await send(firstText)).json()).toEqual({
      reply: question,
      leadId: null,
      ownerCard: null,
    });

    const accepted = await send(secondText);
    const [lead] = await getLeads();
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({
      reply: expect.stringMatching(/передали заявку/iu),
      leadId: lead.id,
      ownerCard: {
        leadId: lead.id,
        text: expect.stringMatching(/Ремонт санузла.*5 м².*к марту/isu),
      },
    });
    expect(lead).toMatchObject({
      fields: TEST_LEAD_FIELDS,
      missing: [],
      status: 'new',
      isDemo: false,
    });
    expect(storedTexts).toEqual([firstText, question, secondText]);
    expect(chat.mock.calls[1][0].messages).toEqual([
      { role: 'user', content: firstText },
      { role: 'assistant', content: question },
      { role: 'user', content: secondText },
    ]);

    const supplement = 'Можно связаться утром 🌞';
    expect((await send(supplement)).json()).toMatchObject({
      leadId: lead.id,
      ownerCard: null,
    });
    expect(await getLeads()).toHaveLength(1);
    expect(await getMessages()).toContainEqual(
      expect.objectContaining({
        conversationId: lead.conversationId,
        from: 'client',
        text: supplement,
      }),
    );
    expect((await getMessages()).at(-1)).toMatchObject({
      from: 'studio',
      text: ru.leadSupplementReply,
    });
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('оставляет сообщение в БД при недоступной модели', async () => {
    await allowClient();
    chat.mockRejectedValue(new LlmUnavailableError('timeout'));

    const response = await send(TEST_LEAD_TEXT);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      reply: getSafeReply(botTestConfig),
      leadId: null,
      ownerCard: null,
    });
    expect(await getLeads()).toEqual([]);
    expect(await getMessages()).toContainEqual(
      expect.objectContaining({ from: 'client', text: TEST_LEAD_TEXT }),
    );
  });

  it('обрабатывает два сообщения одновременно без второй заявки', async () => {
    await allowClient();
    chat.mockImplementation(async () => {
      await getMessages();
      return TEST_SAVE_LEAD;
    });
    const responses = await Promise.all([
      send(TEST_LEAD_TEXT),
      send('Условное дополнение'),
    ]);
    const leads = await getLeads();

    expect(leads).toHaveLength(1);
    expect(
      responses.map(
        (response) => response.json<{ leadId: string | null }>().leadId,
      ),
    ).toEqual([leads[0].id, leads[0].id]);
    expect(
      (await getMessages()).filter(({ from }) => from === 'client'),
    ).toHaveLength(2);
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('возвращает один leadId для независимых обработчиков, одновременно сохраняющих заявку', async () => {
    await allowClient();
    const bothReachedModel = createDeferred();
    chat.mockImplementation(async () => {
      if (chat.mock.calls.length === 2) bothReachedModel.release();
      await bothReachedModel.promise;
      return TEST_SAVE_LEAD;
    });
    const otherService = createConversationService({
      db: fixture.db,
      llm: { chat },
      config: botTestConfig,
    });

    const [first, second] = await Promise.all([
      send(TEST_LEAD_TEXT).then((response) => {
        expect(response.statusCode).toBe(200);
        return response.json<{ reply: string; leadId: string | null }>();
      }),
      otherService.handleMessage({
        telegramId: fixture.telegramId,
        text: TEST_LEAD_TEXT,
        updateId: testUpdateId(),
      }),
    ]);

    const leads = await getLeads();
    expect(leads).toHaveLength(1);
    expect(first.leadId).toBe(leads[0].id);
    expect(second.leadId).toBe(leads[0].id);
    expect([first.reply, second.reply]).toEqual(
      expect.arrayContaining([LEAD_REPLY, ru.leadSupplementReply]),
    );
    const messages = await getMessages();
    expect(messages.filter(({ from }) => from === 'client')).toHaveLength(2);
    expect(messages.filter(({ from }) => from === 'studio')).toMatchObject([
      { text: LEAD_REPLY },
      { text: ru.leadSupplementReply },
    ]);
  });

  it('сохраняет сообщение и тратит лимит один раз для повторов updateId', async () => {
    await allowClient();
    chat.mockResolvedValue(FAQ_REPLY);
    const updateId = testUpdateId();
    const text = 'Есть ли свободное время?';

    const first = await send(text, updateId);
    const repeat = await send(text, updateId);

    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      reply: FAQ_TEXT,
      leadId: null,
      ownerCard: null,
    });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json()).toEqual(first.json());
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await getMessages()).toMatchObject([
      { from: 'client', text, updateId: BigInt(updateId) },
      { from: 'studio', text: FAQ_TEXT },
    ]);
    expect(await getDailyUsage()).toEqual([{ count: 1 }]);

    const otherClient = testTelegramId();
    const otherInvite = await fixture.createInvite();
    expect((await fixture.start(otherInvite, otherClient)).json()).toEqual({
      ok: true,
    });
    const collision = await send(text, updateId, otherClient);
    expect(collision.statusCode).toBe(500);
    expect(collision.json()).toEqual({
      reply: botReplies.unavailable,
      leadId: null,
      ownerCard: null,
    });
    expect(await getDailyUsage(otherClient)).toEqual([]);
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('не подтверждает заявку при ошибке записи Lead', async () => {
    await allowClient();
    chat.mockResolvedValue(TEST_SAVE_LEAD);
    vi.spyOn(leadService, 'createLead').mockRejectedValueOnce(
      new Error('Тестовое отклонение записи'),
    );

    const updateId = testUpdateId();
    const response = await send(TEST_LEAD_TEXT, updateId);

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      leadId: null,
      ownerCard: null,
      reply: botReplies.unavailable,
    });
    expect(await getLeads()).toEqual([]);
    expect(await getMessages()).toMatchObject([
      { from: 'client', text: TEST_LEAD_TEXT },
    ]);

    const retry = await send(TEST_LEAD_TEXT, updateId);
    const [lead] = await getLeads();

    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual({
      reply: LEAD_REPLY,
      leadId: lead.id,
      ownerCard: { leadId: lead.id, text: expect.any(String) },
    });
    expect(await getMessages()).toMatchObject([
      { from: 'client', text: TEST_LEAD_TEXT },
      { from: 'studio', text: LEAD_REPLY },
    ]);
    expect(await getDailyUsage()).toEqual([{ count: 1 }]);
  });
});
