import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLlmClient, LlmUnavailableError } from './index.js';

const env = { LLM_MODEL: 'demo-model', GEMINI_API_KEY: 'demo-gemini' };
const fetchMock = vi.fn<typeof fetch>();
const chat = (timeoutMs = '15000') =>
  createLlmClient({ ...env, LLM_TIMEOUT_MS: timeoutMs }).chat({
    system: 'Правила',
    messages: [],
    tools: [],
  });
const success = () =>
  Response.json({ choices: [{ message: { content: 'Ответ' } }] });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('повторы адаптера', () => {
  it.each([429, 503])('повторяет HTTP %i дважды до успеха', async (status) => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValueOnce(success());
    const pending = chat();
    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ text: 'Ответ', toolCall: null });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    [400, 1],
    [401, 1],
    [429, 3],
    [500, 3],
  ])('завершает HTTP %i после %i попыток', async (status, attempts) => {
    fetchMock.mockImplementation(
      async () => new Response(env.GEMINI_API_KEY, { status }),
    );
    const pending = chat().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await pending).toBeInstanceOf(LlmUnavailableError);
    if (status === 401 || status === 429) {
      expect(await pending).toMatchObject({ reason: 'http_' + status });
    }
    expect(fetchMock).toHaveBeenCalledTimes(attempts);
  });

  it('учитывает Retry-After, который укладывается в таймаут', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { 'Retry-After': '2' } }),
      )
      .mockResolvedValueOnce(success());
    const pending = chat();
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ text: 'Ответ', toolCall: null });
  });

  it('ограничивает ожидание повтора общим таймаутом', async () => {
    fetchMock.mockImplementation(
      async () => new Response(null, { status: 503 }),
    );
    const pending = chat('200').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(200);
    expect(await pending).toBeInstanceOf(LlmUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
