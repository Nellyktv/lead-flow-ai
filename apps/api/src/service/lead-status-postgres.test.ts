import { expect, it } from 'vitest';
import { TEST_LEAD_TEXT, TEST_SAVE_LEAD } from '../test/bot-fixtures.js';
import {
  describePostgres,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';

describePostgres('изменение статуса заявки в PostgreSQL', () => {
  const { allowClient, chat, getLeads, send, changeLeadStatus } =
    useBotPostgres();

  it('при двух одновременных «Беру» сохраняет один переход и возвращает 409 второму запросу', async () => {
    await allowClient();
    chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    expect((await send(TEST_LEAD_TEXT)).statusCode).toBe(200);
    const [lead] = await getLeads();
    expect(lead.status).toBe('new');

    const results = await Promise.all([
      changeLeadStatus(lead.id, 'taken'),
      changeLeadStatus(lead.id, 'taken'),
    ]);
    const [success, conflict] = results.sort(
      (left, right) => left.statusCode - right.statusCode,
    );

    expect(success.statusCode).toBe(200);
    expect(success.json()).toMatchObject({
      lead: { id: lead.id, status: 'taken' },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ status: 'taken' });
    expect(await getLeads()).toEqual([{ ...lead, status: 'taken' }]);
  });
});
