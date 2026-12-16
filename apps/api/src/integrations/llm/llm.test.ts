import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOLS } from '../../agent/tools.constants.js';
import {
  createLlmClient,
  LlmUnavailableError,
  type LlmRequest,
} from './index.js';

const env = {
  LLM_MODEL: 'demo-model',
  GEMINI_API_KEY: 'demo-gemini',
  DEEPSEEK_API_KEY: 'demo-deepseek',
};
const userText = 'Выдуманный запрос';
const request: LlmRequest = {
  system: 'Правила студии',
  messages: [{ role: 'user', content: userText }],
  tools: TOOLS.filter(({ name }) => name === 'estimate'),
};
const fetchMock = vi.fn<typeof fetch>();
const chat = () => createLlmClient(env).chat(request);
const completion = (message: unknown) => ({ choices: [{ message }] });
const success = () => Response.json(completion({ content: 'Ответ' }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('createLlmClient', () => {
  it.each([
    [
      undefined,
      'https://generativelanguage.googleapis.com/v1beta/openai',
      env.GEMINI_API_KEY,
    ],
    ['deepseek', 'https://api.deepseek.com', env.DEEPSEEK_API_KEY],
  ] as const)(
    'отправляет запрос выбранному провайдеру %s',
    async (provider, baseUrl, key) => {
      fetchMock.mockResolvedValue(success());
      const client = createLlmClient({ ...env, LLM_PROVIDER: provider });
      await expect(client.chat(request)).resolves.toEqual({
        text: 'Ответ',
        toolCall: null,
      });
      const [url, options] = fetchMock.mock.calls[0];
      expect(String(url)).toBe(baseUrl + '/chat/completions');
      expect(options?.method).toBe('POST');
      expect(new Headers(options?.headers).get('authorization')).toBe(
        'Bearer ' + key,
      );
      expect(JSON.parse(String(options?.body))).toMatchObject({
        model: env.LLM_MODEL,
        messages: [
          { role: 'system', content: request.system },
          ...request.messages,
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'estimate',
              description: request.tools[0].description,
              parameters: {
                type: 'object',
                properties: {
                  serviceKey: { type: 'string', minLength: 1 },
                  areaM2: { type: 'number' },
                },
                required: ['serviceKey', 'areaM2'],
                additionalProperties: false,
              },
            },
          },
        ],
        tool_choice: 'auto',
      });
    },
  );

  it.each(['deepseek', 'gemini'])(
    'передаёт строгую границу площади в формате %s',
    async (provider) => {
      fetchMock.mockResolvedValue(success());
      await createLlmClient({ ...env, LLM_PROVIDER: provider }).chat({
        ...request,
        tools: TOOLS,
      });
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      const parameters = (name: string) =>
        body.tools.find(
          (tool: { function: { name: string } }) => tool.function.name === name,
        ).function.parameters;
      const area =
        provider === 'deepseek'
          ? { type: 'number', exclusiveMinimum: 0 }
          : { type: 'number', minimum: 0, exclusiveMinimum: true };
      expect(parameters('estimate').properties.areaM2).toEqual(area);
      expect(
        parameters('save_lead').properties.fields.properties.areaM2,
      ).toEqual(area);
      if (provider === 'deepseek') {
        expect(body.thinking).toEqual({ type: 'disabled' });
      } else {
        expect(body).not.toHaveProperty('thinking');
      }
    },
  );

  it('связывает результат инструмента с вызовом в истории', async () => {
    fetchMock.mockResolvedValue(success());
    await createLlmClient(env).chat({
      ...request,
      messages: [
        ...request.messages,
        { role: 'assistant', toolName: 'estimate', args: { area: 5 } },
        { role: 'tool', toolName: 'estimate', content: '{"total":10}' },
      ],
    });
    const { messages } = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const call = messages[2].tool_calls[0];
    expect(call.id).toEqual(expect.any(String));
    expect(call).toMatchObject({
      type: 'function',
      function: { name: 'estimate', arguments: '{"area":5}' },
    });
    expect(messages[3]).toMatchObject({
      role: 'tool',
      tool_call_id: call.id,
      content: '{"total":10}',
    });
  });

  it('возвращает имя вызванной функции и разобранные аргументы', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        completion({
          content: null,
          tool_calls: [
            {
              id: 'demo-call',
              type: 'function',
              function: { name: 'estimate', arguments: '{"area":5}' },
            },
          ],
        }),
      ),
    );
    await expect(chat()).resolves.toEqual({
      text: null,
      toolCall: { name: 'estimate', args: { area: 5 } },
    });
  });

  it('опускает tool_choice без инструментов', async () => {
    fetchMock.mockResolvedValue(success());
    await createLlmClient(env).chat({ ...request, tools: [] });
    expect(
      JSON.parse(String(fetchMock.mock.calls[0][1]?.body)),
    ).not.toHaveProperty('tool_choice');
  });

  it.each(['length', 'content_filter', null])(
    'принимает текст при finish_reason %s',
    async (reason) => {
      fetchMock.mockResolvedValue(
        Response.json({
          choices: [{ finish_reason: reason, message: { content: 'Ответ' } }],
        }),
      );
      await expect(chat()).resolves.toEqual({ text: 'Ответ', toolCall: null });
    },
  );

  const call = {
    type: 'function',
    function: { name: 'estimate', arguments: '{}' },
  };
  it.each([
    [
      'первый из параллельных вызовов',
      [call, { ...call, function: { name: 'other', arguments: '{}' } }],
    ],
    ['вызов без type', [{ function: call.function }]],
    [
      'вызов с пустой строкой аргументов',
      [{ ...call, function: { name: 'estimate', arguments: '' } }],
    ],
  ] as const)('принимает %s', async (_, calls) => {
    fetchMock.mockResolvedValue(
      Response.json(completion({ content: null, tool_calls: calls })),
    );
    await expect(chat()).resolves.toEqual({
      text: null,
      toolCall: { name: 'estimate', args: {} },
    });
  });

  it('сообщает причину ошибки настройки', () => {
    expect(() => createLlmClient({})).toThrowError(
      expect.objectContaining({ reason: 'bad_config' }),
    );
  });

  it('скрывает ключ и текст сообщения при сетевой ошибке', async () => {
    fetchMock.mockRejectedValue(new Error(env.GEMINI_API_KEY + userText));
    const error: unknown = await chat().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect(String(error)).not.toContain(env.GEMINI_API_KEY);
    expect(String(error)).not.toContain(userText);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    '',
    'не JSON',
    '{}',
    '{"choices":[]}',
    JSON.stringify(completion({ content: ' ' })),
    JSON.stringify(completion({ content: 1 })),
    JSON.stringify(
      completion({
        content: null,
        tool_calls: [
          {
            id: 'demo',
            type: 'function',
            function: { name: 'estimate', arguments: '{' },
          },
        ],
      }),
    ),
  ])('отклоняет пустой или некорректный ответ %j', async (body) => {
    fetchMock.mockResolvedValue(new Response(body));
    const error = await chat().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect(error).toMatchObject({ reason: 'invalid_response' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('проверяет дедлайн после разбора успешного ответа', async () => {
    vi.useFakeTimers();
    const timeoutMs = 100;
    const deadline = Date.now() + timeoutMs;
    const response = success();
    vi.spyOn(response, 'json').mockResolvedValue(
      completion({
        get content() {
          vi.setSystemTime(deadline + 1);
          return 'Ответ';
        },
      }),
    );
    fetchMock.mockResolvedValue(response);
    const client = createLlmClient({
      ...env,
      LLM_TIMEOUT_MS: String(timeoutMs),
    });
    await expect(client.chat(request)).rejects.toMatchObject({
      reason: 'timeout',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(['заголовков', 'тела'])(
    'отменяет ожидание %s через 15 секунд',
    async (stage) => {
      vi.useFakeTimers();
      let signal: AbortSignal | null | undefined;
      fetchMock.mockImplementation(async (_, options) => {
        signal = options?.signal;
        if (stage === 'заголовков') {
          return new Promise<Response>((_, reject) =>
            signal?.addEventListener('abort', () => reject(new Error())),
          );
        }
        return new Response(
          new ReadableStream({
            start(controller) {
              signal?.addEventListener('abort', () =>
                controller.error(new Error()),
              );
            },
          }),
        );
      });
      const pending = chat().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(14999);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signal?.aborted).toBe(true);
      const error = await pending;
      expect(error).toBeInstanceOf(LlmUnavailableError);
      expect(error).toMatchObject({ reason: 'timeout' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
});
