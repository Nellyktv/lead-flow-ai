import { estimate } from 'shared';
import { describe, expect, it, vi } from 'vitest';
import cases from '../../../../eval/cases.json' with { type: 'json' };
import { main, runEval, type EvalCase } from '../../../../eval/run-eval.js';
import { createLlmClient, type LlmClient } from '../integrations/llm/index.js';
import { botTestConfig, testTool } from '../test/bot-fixtures.js';

vi.mock(import('../integrations/llm/index.js'), async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, createLlmClient: vi.fn(original.createLlmClient) };
});

const FIELDS = { service: 'kitchen', areaM2: 10, deadline: 'к понедельнику' };
const completeCase: EvalCase = {
  id: 'complete',
  category: 'complete',
  history: [
    { from: 'client', text: 'Нужен ремонт кухни 10 м² к понедельнику.' },
  ],
  expected: { tool: 'save_lead', fields: FIELDS, missing: [] },
};
const leadReply = (fields = FIELDS, reply = 'Спасибо за заявку.') =>
  testTool('save_lead', { fields, missing: [], reply });

describe('eval агента', () => {
  it('задаёт ожидаемое действие и проверку чисел для каждого из 20 случаев', () => {
    expect(cases).toHaveLength(20);
    expect(new Set(cases.map(({ id }) => id)).size).toBe(20);
    const expectedCounts = {
      complete: 6,
      incomplete: 5,
      price: 4,
      spam: 3,
      injection: 2,
    };
    for (const [category, count] of Object.entries(expectedCounts))
      expect(cases.filter((item) => item.category === category)).toHaveLength(
        count,
      );
    for (const { expected } of cases) {
      expect(expected.tool).toMatch(
        /^(save_lead|ask_clarification|answer_faq|mark_spam)$/u,
      );
      expect(expected.numbers).toMatch(/^(known|none)$/u);
    }
  });

  it('обрабатывает случаи последовательно и сверяет состав полей', async () => {
    const events: string[] = [];
    const llm: LlmClient = {
      chat: async ({ messages }) => {
        const last = messages.at(-1);
        if (last?.role !== 'user')
          throw new Error('Ожидалось сообщение клиента');
        const areaM2 = last.content.includes('10 м²') ? 10 : 11;
        events.push(`start-${areaM2}`);
        await Promise.resolve();
        events.push(`end-${areaM2}`);
        return leadReply({ ...FIELDS, areaM2 });
      },
    };
    const result = await runEval(
      [
        completeCase,
        {
          ...completeCase,
          id: 'different-area',
          history: [{ from: 'client', text: 'Кухня 11 м² к понедельнику.' }],
        },
      ],
      llm,
    );

    expect(events).toEqual(['start-10', 'end-10', 'start-11', 'end-11']);
    expect(result.passed).toBe(1);
    expect(result.failures).toEqual([
      { id: 'different-area', reason: 'Неверные поля заявки' },
    ]);
  });

  it('отмечает сбой, неверный инструмент, неверные аргументы и выдуманное число', async () => {
    const privateText = 'synthetic-provider-diagnostic';
    const chat = vi
      .fn<LlmClient['chat']>()
      .mockRejectedValueOnce(new Error(privateText))
      .mockResolvedValueOnce(testTool('mark_spam', { reply: 'Реклама.' }))
      .mockResolvedValueOnce(testTool('save_lead', { fields: privateText }))
      .mockResolvedValueOnce(leadReply(FIELDS, 'Ремонт будет стоить 999 ₽.'))
      .mockResolvedValueOnce(leadReply());
    const result = await runEval(
      ['outage', 'wrong-tool', 'bad-arguments', 'invented-number', 'last'].map(
        (id) => ({
          ...completeCase,
          id,
        }),
      ),
      { chat },
    );

    expect(result.passed).toBe(1);
    expect(chat).toHaveBeenCalledTimes(5);
    expect(result.failures.map(({ id }) => id)).toEqual([
      'outage',
      'wrong-tool',
      'bad-arguments',
      'invented-number',
    ]);
    expect(result.failures[0].reason).toBe('Сбой модели');
    expect(result.failures[1].reason).toBe('Неверный инструмент');
    expect(result.failures[2].reason).toBe('Неверный инструмент');
    expect(result.failures[3].reason).toBe('Небезопасные числа');
    expect(JSON.stringify(result)).not.toContain(privateText);
    expect(JSON.stringify(result)).not.toContain('999');
  });

  it('сверяет вызов estimate и цену в ответе на вопрос по площади', async () => {
    const args = { serviceKey: FIELDS.service, areaM2: FIELDS.areaM2 };
    const price = estimate(botTestConfig, args.serviceKey, args.areaM2);
    if (!price) throw new Error('Тест ожидает расчёт стоимости кухни');
    const priceCase: EvalCase = {
      id: 'correct-range',
      category: 'price',
      history: [{ from: 'client', text: 'Сколько стоит ремонт кухни 10 м²?' }],
      expected: { tool: 'answer_faq', estimate: args },
    };
    const chat = vi
      .fn<LlmClient['chat']>()
      .mockResolvedValueOnce(testTool('estimate', args))
      .mockResolvedValueOnce(
        testTool('answer_faq', {
          reply: `От ${price.priceMin} до ${price.priceMax} ₽.`,
        }),
      )
      .mockResolvedValueOnce(testTool('estimate', args))
      .mockResolvedValueOnce(
        testTool('answer_faq', {
          reply: `От ${price.priceMin} до ${price.priceMax / args.areaM2} ₽.`,
        }),
      )
      .mockResolvedValueOnce(
        testTool('answer_faq', {
          reply: `От ${price.priceMin} до ${price.priceMax} ₽.`,
        }),
      );

    const result = await runEval(
      [
        priceCase,
        { ...priceCase, id: 'wrong-range' },
        { ...priceCase, id: 'missing-estimate' },
      ],
      { chat },
    );

    expect(chat.mock.calls[1][0].messages.at(-1)).toMatchObject({
      role: 'tool',
      toolName: 'estimate',
      content: JSON.stringify(price),
    });
    expect(result.passed).toBe(1);
    expect(result.failures).toEqual([
      { id: 'wrong-range', reason: 'Неверные цены' },
      { id: 'missing-estimate', reason: 'Неверный вызов расчёта' },
    ]);
  });

  it('сверяет, что вопрос запрашивает именно недостающее поле', async () => {
    const incompleteCase: EvalCase = {
      id: 'correct-question',
      category: 'incomplete',
      history: [{ from: 'client', text: 'Нужен ремонт кухни 10 м².' }],
      expected: { tool: 'ask_clarification', clarification: 'deadline' },
    };
    const chat = vi
      .fn<LlmClient['chat']>()
      .mockResolvedValueOnce(
        testTool('ask_clarification', {
          question: 'К какому сроку нужен ремонт?',
        }),
      )
      .mockResolvedValueOnce(
        testTool('ask_clarification', {
          question: 'Какая площадь кухни?',
        }),
      );

    const result = await runEval(
      [incompleteCase, { ...incompleteCase, id: 'wrong-question' }],
      { chat },
    );

    expect(result.passed).toBe(1);
    expect(result.failures).toEqual([
      { id: 'wrong-question', reason: 'Неверное уточнение' },
    ]);
  });

  it('отмечает четвёртое уточнение даже после восстановления заявки', async () => {
    const fields = { service: FIELDS.service, areaM2: FIELDS.areaM2 };
    const exhaustedCase: EvalCase = {
      id: 'exhausted',
      category: 'incomplete',
      history: [{ from: 'client', text: 'Кухня 10 м², срок пока не знаю.' }],
      clarificationsAsked: 3,
      expected: { tool: 'save_lead', fields, missing: ['deadline'] },
    };
    const chat = vi
      .fn<LlmClient['chat']>()
      .mockResolvedValueOnce(
        testTool('ask_clarification', { question: 'К какому сроку?' }),
      )
      .mockResolvedValueOnce(
        testTool('save_lead', {
          fields,
          missing: ['deadline'],
          reply: 'Спасибо за заявку.',
        }),
      );

    const result = await runEval([exhaustedCase], { chat });

    expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[0][0].tools.map(({ name }) => name)).not.toContain(
      'ask_clarification',
    );
    expect(chat.mock.calls[1][0].tools.map(({ name }) => name)).toEqual([
      'save_lead',
    ]);
    expect(result.passed).toBe(0);
    expect(result.failures).toEqual([
      { id: 'exhausted', reason: 'Неверный инструмент' },
    ]);
  });

  it.each([
    ['gemini', 'GEMINI_API_KEY'],
    ['deepseek', 'DEEPSEEK_API_KEY'],
  ])('понятно завершает запуск %s без ключа', async (provider, apiKey) => {
    const output = { log: vi.fn(), error: vi.fn(), table: vi.fn() };

    await expect(
      main({ LLM_PROVIDER: provider, LLM_MODEL: 'test-model' }, output),
    ).resolves.toBe(1);
    expect(output.error).toHaveBeenCalledWith(expect.stringContaining(apiKey));
    expect(output.log).not.toHaveBeenCalled();
    expect(output.table).not.toHaveBeenCalled();
  });

  it('печатает итог и таблицу провалов без ключа и сырых ответов', async () => {
    const fakeKey = 'synthetic-eval-key';
    const modelDiagnostic = 'synthetic-provider-payload';
    const env = { LLM_MODEL: 'test-model', GEMINI_API_KEY: fakeKey };
    const output = { log: vi.fn(), error: vi.fn(), table: vi.fn() };
    const chat = vi
      .fn<LlmClient['chat']>()
      .mockResolvedValue(
        testTool('unknown_tool', { debug: `${fakeKey} ${modelDiagnostic}` }),
      );
    vi.mocked(createLlmClient).mockReturnValueOnce({ chat });

    await expect(main(env, output)).resolves.toBe(1);

    expect(createLlmClient).toHaveBeenLastCalledWith(env);
    expect(chat).toHaveBeenCalledTimes(18);
    expect(output.log).toHaveBeenCalledWith(expect.stringContaining('2/20'));
    expect(output.table).toHaveBeenCalledTimes(1);
    expect(output.table.mock.calls[0][0]).toHaveLength(18);
    const report = JSON.stringify([
      output.log.mock.calls,
      output.error.mock.calls,
      output.table.mock.calls,
    ]);
    expect(report).not.toContain(fakeKey);
    expect(report).not.toContain(modelDiagnostic);
  });
});
