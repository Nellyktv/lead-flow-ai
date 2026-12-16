import { expect, it } from 'vitest';
import {
  describePostgres,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';
import { consumeModelRequest, DAILY_MODEL_LIMIT } from './usage-service.js';

describePostgres('общий лимит запросов к модели в PostgreSQL', () => {
  const fixture = useBotPostgres();

  it('при одновременных запросах пропускает ровно дневной лимит', async () => {
    // Вход без кода нужен фикстуре, чтобы очистить служебный счётчик.
    await fixture.start();
    const localDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Minsk',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const extraRequests = 30;

    const results = await Promise.all(
      Array.from({ length: DAILY_MODEL_LIMIT + extraRequests }, () =>
        consumeModelRequest(fixture.db, localDate),
      ),
    );

    expect(results.filter(Boolean)).toHaveLength(DAILY_MODEL_LIMIT);
  });
});
