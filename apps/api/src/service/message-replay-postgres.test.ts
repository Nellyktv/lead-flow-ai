import { expect, it } from 'vitest';
import { botTestConfig, testTool } from '../test/bot-fixtures.js';
import {
  createDeferred,
  describePostgres,
  testUpdateId,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';
import { createConversationService } from './conversation-service.js';

describePostgres('конкурентная доставка сообщения в PostgreSQL', () => {
  const fixture = useBotPostgres();
  const { allowClient, chat, getDailyUsage, getMessages, send } = fixture;

  it('для одного updateId сохраняет один ответ и учитывает одно уточнение', async () => {
    await allowClient();
    const firstReachedModel = createDeferred();
    const secondReachedModel = createDeferred();
    const releaseModel = createDeferred();
    const question = 'Какая площадь санузла?';
    chat.mockImplementation(async () => {
      const reachedModel =
        chat.mock.calls.length === 1 ? firstReachedModel : secondReachedModel;
      reachedModel.release();
      await releaseModel.promise;
      return testTool('ask_clarification', { question });
    });
    const otherService = createConversationService({
      db: fixture.db,
      llm: { chat },
      config: botTestConfig,
    });
    const text = 'Нужен ремонт санузла';
    const updateId = testUpdateId();

    const first = send(text, updateId).then((response) => {
      expect(response.statusCode).toBe(200);
      return response.json<{ reply: string; leadId: string | null }>();
    });
    await firstReachedModel.promise;
    const second = otherService.handleMessage({
      telegramId: fixture.telegramId,
      text,
      updateId,
    });
    await secondReachedModel.promise;
    releaseModel.release();

    const [response, repeated] = await Promise.all([first, second]);
    expect(response).toEqual({
      reply: question,
      leadId: null,
      ownerCard: null,
    });
    expect(repeated).toEqual(response);
    expect(await getMessages()).toMatchObject([
      { from: 'client', text, updateId: BigInt(updateId) },
      { from: 'studio', text: question },
    ]);
    expect(await getDailyUsage()).toEqual([{ count: 1 }]);
    await expect(
      fixture.db.conversation.findFirstOrThrow({
        where: { client: { telegramId: fixture.telegramId } },
        select: { clarificationsAsked: true },
      }),
    ).resolves.toEqual({ clarificationsAsked: 1 });
  });
});
