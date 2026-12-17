import { setImmediate } from 'node:timers/promises';
import { botReplies, DAILY_MESSAGE_LIMIT } from 'shared';
import { expect, it } from 'vitest';
import ru from '../i18n/ru.json' with { type: 'json' };
import {
  botTestConfig,
  TEST_LEAD_TEXT,
  TEST_SAVE_LEAD,
  testTool,
} from '../test/bot-fixtures.js';
import {
  createDeferred,
  describePostgres,
  testUpdateId,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';
import { getDueReminders } from './reminder-service.js';
import { getWeekStats } from './stats-service.js';

const NEW_LEAD_REPLY =
  'Опишите, что нужно отремонтировать. Например: «кухня 12 м², нужно к сентябрю».';
const SUPPLEMENT_REPLY =
  'Добавили к вашей заявке. Если нужен другой ремонт, нажмите «Новая заявка» или отправьте /new.';
const SECOND_TEXT = 'Можно обновить ещё один санузел, площадь 5 м², к марту?';
const CLARIFICATION = 'Какая площадь санузла?';
const ASK_AREA = testTool('ask_clarification', { question: CLARIFICATION });

describePostgres('новая заявка клиента', () => {
  const bot = useBotPostgres();
  const { chat, send, startNewLead, getLeads, getMessages, getDailyUsage } =
    bot;
  const getConversations = () =>
    bot.db.client
      .findUnique({
        where: { telegramId: bot.telegramId },
        include: { conversations: true },
      })
      .then((client) => client?.conversations ?? []);

  it('сохраняет вторую заявку в новом диалоге и оставляет прежний статус и историю', async () => {
    await bot.allowClient();
    chat.mockResolvedValueOnce(ASK_AREA).mockResolvedValueOnce(TEST_SAVE_LEAD);
    await send(TEST_LEAD_TEXT);
    const first = (await send('Уточняю: площадь 5 м²')).json<{
      leadId: string;
    }>();
    expect(first.leadId).toEqual(expect.any(String));
    expect((await bot.changeLeadStatus(first.leadId, 'taken')).statusCode).toBe(
      200,
    );
    const [original] = await getLeads();
    const originalMessages = await getMessages();

    const response = await startNewLead();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ reply: NEW_LEAD_REPLY });
    expect(await getDailyUsage()).toEqual([{ count: 2 }]);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(await getConversations()).toMatchObject([
      { id: original.conversationId, activeFor: null },
    ]);

    chat.mockResolvedValueOnce(ASK_AREA).mockResolvedValueOnce(TEST_SAVE_LEAD);
    expect((await send(SECOND_TEXT)).json()).toMatchObject({
      reply: CLARIFICATION,
      leadId: null,
    });
    expect(chat.mock.lastCall?.[0].messages).toEqual([
      { role: 'user', content: SECOND_TEXT },
    ]);
    expect(await getConversations()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: original.conversationId,
          clarificationsAsked: 1,
        }),
        expect.objectContaining({
          activeFor: expect.any(String),
          clarificationsAsked: 1,
        }),
      ]),
    );
    const second = (await send('Площадь второго санузла тоже 5 м²')).json<{
      leadId: string;
      ownerCard: { leadId: string };
    }>();
    expect(second.leadId).toEqual(expect.any(String));
    expect(second.leadId).not.toBe(first.leadId);
    expect(second.ownerCard).toMatchObject({ leadId: second.leadId });
    expect(await getLeads()).toEqual(
      expect.arrayContaining([
        original,
        expect.objectContaining({ id: second.leadId, status: 'new' }),
      ]),
    );
    expect(await getLeads()).toHaveLength(2);
    expect(
      (await getMessages()).filter(
        ({ conversationId }) => conversationId === original.conversationId,
      ),
    ).toEqual(originalMessages);
  });

  it('до регистрации подсказывает /start и ничего не сохраняет', async () => {
    const response = await startNewLead();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ reply: botReplies.startRequired });
    expect(chat).not.toHaveBeenCalled();
    expect(await getDailyUsage()).toEqual([]);
    expect(
      await bot.db.client.findUnique({ where: { telegramId: bot.telegramId } }),
    ).toBeNull();
  });

  it('оставляет незавершённый диалог и его уточнения на месте', async () => {
    await bot.allowClient();
    expect((await startNewLead()).json()).toEqual({ reply: NEW_LEAD_REPLY });
    expect(await getConversations()).toEqual([]);
    expect(await getDailyUsage()).toEqual([]);
    chat.mockResolvedValueOnce(ASK_AREA);
    expect((await send(TEST_LEAD_TEXT)).json()).toMatchObject({
      reply: CLARIFICATION,
      leadId: null,
    });
    const before = await getConversations();
    expect(before).toMatchObject([{ clarificationsAsked: 1 }]);
    const messages = await getMessages();
    expect((await startNewLead()).json()).toEqual({
      reply: 'Продолжаем текущую заявку. Опишите, что нужно отремонтировать.',
    });
    expect(await getConversations()).toEqual(before);
    expect(await getMessages()).toEqual(messages);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await getDailyUsage()).toEqual([{ count: 1 }]);
  });

  it('дополняет заявку до команды и после неё воспроизводит ответ на старый updateId', async () => {
    await bot.allowClient();
    chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    const updateId = testUpdateId();
    const response = await send(TEST_LEAD_TEXT, updateId);
    const initial = response.json<{ leadId: string; reply: string }>();
    expect(initial.leadId).toEqual(expect.any(String));
    const supplement = (await send('Можно связаться утром.')).json();
    expect(supplement).toEqual({
      reply: SUPPLEMENT_REPLY,
      leadId: initial.leadId,
      ownerCard: null,
    });
    const before = await getMessages();

    expect((await startNewLead()).json()).toEqual({ reply: NEW_LEAD_REPLY });
    expect((await send(TEST_LEAD_TEXT, updateId)).json()).toEqual({
      ...initial,
      ownerCard: null,
    });
    expect(await getMessages()).toEqual(before);
    expect(await getDailyUsage()).toEqual([{ count: 2 }]);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await getConversations()).toMatchObject([{ activeFor: null }]);
  });

  it('повтор команды из пустого диалога не закрывает более позднюю заявку', async () => {
    await bot.allowClient();
    const commandId = testUpdateId();
    const repeat = () => startNewLead(bot.telegramId, commandId);
    expect((await repeat()).statusCode).toBe(200);
    expect(await getConversations()).toEqual([]);
    chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    const first = (await send(TEST_LEAD_TEXT, commandId + 1)).json<{
      leadId: string;
    }>();
    expect(first.leadId).toEqual(expect.any(String));
    expect((await repeat()).statusCode).toBe(200);
    expect(
      (await send('Ещё одно уточнение', commandId + 2)).json(),
    ).toMatchObject({
      leadId: first.leadId,
      reply: SUPPLEMENT_REPLY,
    });
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('повтор уже выполненной команды не закрывает вторую заявку', async () => {
    await bot.allowClient();
    chat
      .mockResolvedValueOnce(TEST_SAVE_LEAD)
      .mockResolvedValueOnce(TEST_SAVE_LEAD);
    const commandId = testUpdateId();
    await send(TEST_LEAD_TEXT, commandId - 1);
    const repeat = () => startNewLead(bot.telegramId, commandId);
    expect((await repeat()).statusCode).toBe(200);
    const second = (await send(SECOND_TEXT, commandId + 1)).json<{
      leadId: string;
    }>();
    expect(second.leadId).toEqual(expect.any(String));
    // Вне окна сравнения updateId защищает уникальный маркер закрытия.
    await bot.db.message.update({
      where: { updateId: BigInt(commandId + 1) },
      data: { createdAt: new Date(0) },
    });
    expect((await repeat()).statusCode).toBe(200);
    expect((await send('Уточнение ко второй заявке')).json()).toMatchObject({
      leadId: second.leadId,
      reply: SUPPLEMENT_REPLY,
    });
    expect(await getConversations()).toHaveLength(2);
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('не сбрасывает исчерпанный лимит и не расходует его самой командой', async () => {
    await bot.allowClient();
    chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    expect((await send(TEST_LEAD_TEXT)).json()).toMatchObject({
      leadId: expect.any(String),
    });
    for (let index = 1; index < DAILY_MESSAGE_LIMIT; index += 1) {
      expect((await send('Ещё одно уточнение к заявке.')).json()).toMatchObject(
        {
          reply: SUPPLEMENT_REPLY,
        },
      );
    }

    expect((await startNewLead()).json()).toEqual({ reply: NEW_LEAD_REPLY });
    expect((await send(SECOND_TEXT)).json()).toMatchObject({
      reply: ru.dailyLimitReply,
      leadId: null,
    });
    expect(await getDailyUsage()).toEqual([{ count: DAILY_MESSAGE_LIMIT }]);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await getConversations()).toMatchObject([{ activeFor: null }]);
  });

  it('ждёт обработки предыдущего сообщения и оставляет ровно один текущий диалог', async () => {
    await bot.allowClient();
    const firstTurnEntered = createDeferred();
    const releaseFirstTurn = createDeferred();
    chat.mockImplementationOnce(async () => {
      firstTurnEntered.release();
      await releaseFirstTurn.promise;
      return TEST_SAVE_LEAD;
    });
    const first = send(TEST_LEAD_TEXT);
    await firstTurnEntered.promise;

    let completed = 0;
    const requests = [startNewLead(), startNewLead()].map(async (request) => {
      const response = await request;
      completed += 1;
      return response;
    });
    await setImmediate();
    const completedWhileModelWaited = completed;
    releaseFirstTurn.release();
    const [firstResult, ...newResults] = await Promise.all([
      first,
      ...requests,
    ]);
    expect(completedWhileModelWaited).toBe(0);
    const { leadId } = firstResult.json<{ leadId: string }>();
    expect(leadId).toEqual(expect.any(String));
    for (const result of newResults)
      expect(result.json()).toEqual({ reply: NEW_LEAD_REPLY });

    chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    const results = await Promise.all([send(SECOND_TEXT), send(SECOND_TEXT)]);
    const ids = results.map(
      (result) => result.json<{ leadId: string }>().leadId,
    );
    expect(ids[0]).toEqual(expect.any(String));
    expect(ids[0]).not.toBe(leadId);
    expect(ids[1]).toBe(ids[0]);
    const conversations = await getConversations();
    expect(conversations).toHaveLength(2);
    expect(conversations.filter(({ activeFor }) => activeFor)).toHaveLength(1);
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('учитывает обе рабочие заявки в карточках, Outbox, напоминаниях и статистике', async () => {
    await bot.allowClient();
    chat.mockResolvedValue(TEST_SAVE_LEAD);
    const first = (await send(TEST_LEAD_TEXT)).json<{ leadId: string }>();
    expect((await startNewLead()).json()).toEqual({ reply: NEW_LEAD_REPLY });
    const second = (await send(SECOND_TEXT)).json<{
      leadId: string;
      ownerCard: { leadId: string };
    }>();
    expect(second.ownerCard).toMatchObject({ leadId: second.leadId });
    const ids = [first.leadId, second.leadId];
    expect(await bot.db.outbox.count({ where: { leadId: { in: ids } } })).toBe(
      2,
    );

    const { workingHours } = botTestConfig;
    const now = new Date('2032-01-05T11:00:00Z');
    const stats = () =>
      getWeekStats(bot.db, workingHours.timezone, 'owner', now);
    const before = await stats();
    await bot.db.lead.updateMany({
      where: { id: { in: ids } },
      data: { createdAt: new Date('2032-01-05T07:00:00Z') },
    });
    expect((await stats()).total).toBe(before.total + 2);
    const reminders = await getDueReminders(bot.db, workingHours, 2, now);
    expect(reminders.map(({ leadId }) => leadId)).toEqual(
      expect.arrayContaining(ids),
    );
  });
});
