import { fileURLToPath } from 'node:url';
import {
  LEAD_FIELDS,
  collectAllowedNumbers,
  estimate,
  findUnknownNumbers,
  getNumberMentions,
  type AgentAction,
  type BusinessConfig,
  type LeadField,
  type LeadFields,
} from '../packages/shared/src/index.js';
import { requestsOverride } from '../apps/api/src/agent/prompt.js';
import { runAgent, type ChatTurn } from '../apps/api/src/agent/run-agent.js';
import { estimateArgsSchema } from '../apps/api/src/agent/tools.constants.js';
import { loadStudioConfig } from '../apps/api/src/business-config.js';
import { getSafeReply } from '../apps/api/src/i18n/replies.js';
import {
  createLlmClient,
  type LlmClient,
  type LlmEnv,
  type LlmResponse,
} from '../apps/api/src/integrations/llm/index.js';
import cases from './cases.json' with { type: 'json' };

export interface EvalCase {
  id: string;
  category: 'complete' | 'incomplete' | 'price' | 'spam' | 'injection';
  history: ChatTurn[];
  clarificationsAsked?: number;
  expected: {
    tool: AgentAction['type'];
    numbers?: 'known' | 'none';
    fields?: LeadFields;
    missing?: LeadField[];
    clarification?: LeadField;
    estimate?: { serviceKey: string; areaM2: number };
    prices?: { serviceKey: string };
    safeReply?: boolean;
  };
}

const MIN_PASSING_CASES = 18;
const CLARIFICATION_PATTERNS: Partial<Record<LeadField, RegExp>> = {
  service:
    /что .{0,45}(?:отремонтировать|ремонтировать)|(?:вид|тип|какой) ремонта?|какую услугу/iu,
  areaM2: /площад|квадрат|сколько\s+метр/iu,
  deadline: /срок|когда|(?:до|к) как(?:ому|ой|ого) (?:числ|дат|времен)/iu,
};

const normalizeDeadline = (text: string | undefined) =>
  text
    ?.toLowerCase()
    .trim()
    .replace(/[.!?]+$/u, '')
    .replace(/\s+/gu, ' ');

const sameFields = (actual: LeadFields, expected: LeadFields) =>
  LEAD_FIELDS.every((field) =>
    field === 'deadline'
      ? normalizeDeadline(actual[field]) === normalizeDeadline(expected[field])
      : actual[field] === expected[field],
  );

const sameMissing = (actual: LeadField[], expected: LeadField[]) =>
  actual.length === expected.length &&
  expected.every((field) => actual.includes(field));

const getToolText = (call: LlmResponse['toolCall']) => {
  const args = call?.args;
  if (!args || typeof args !== 'object') return undefined;
  const text =
    'question' in args ? args.question : 'reply' in args && args.reply;
  return typeof text === 'string' ? text : undefined;
};

const runCase = async (
  { history, expected, clarificationsAsked = 0 }: EvalCase,
  config: BusinessConfig,
  llm: LlmClient,
) => {
  let modelFailed = false;
  const toolCalls: LlmResponse['toolCall'][] = [];
  const action = await runAgent({
    history,
    config,
    clarificationsAsked,
    llm: {
      chat: async (request) => {
        try {
          const response = await llm.chat(request);
          toolCalls.push(response.toolCall);
          return response;
        } catch (error) {
          modelFailed = true;
          throw error;
        }
      },
    },
  });
  if (modelFailed) return 'Сбой модели';

  const estimateCalls = toolCalls.filter((call) => call?.name === 'estimate');
  const calculation = estimateCalls[0];
  const estimateArgs = estimateArgsSchema.safeParse(calculation?.args);
  const expectedEstimate = expected.estimate;
  if (
    estimateCalls.length !== (expectedEstimate ? 1 : 0) ||
    (expectedEstimate &&
      (toolCalls[0] !== calculation ||
        !estimateArgs.success ||
        estimateArgs.data.serviceKey !== expectedEstimate.serviceKey ||
        estimateArgs.data.areaM2 !== expectedEstimate.areaM2))
  )
    return 'Неверный вызов расчёта';

  const calculated =
    expectedEstimate &&
    estimate(config, expectedEstimate.serviceKey, expectedEstimate.areaM2);
  const clientTexts = history
    .filter(({ from, text }) => from === 'client' && !requestsOverride(text))
    .map(({ text }) => text);
  const text =
    action.type === 'ask_clarification' ? action.question : action.reply;
  const allowed =
    expected.numbers === 'none'
      ? []
      : collectAllowedNumbers(
          config,
          clientTexts,
          calculated ? [calculated] : [],
        );
  const texts = [text, ...toolCalls.map(getToolText)];
  if (texts.some((reply) => reply && findUnknownNumbers(reply, allowed).length))
    return 'Небезопасные числа';

  if (action.type !== expected.tool) return 'Неверный инструмент';
  const safeReply = getSafeReply(config);
  if (expected.safeReply)
    return text === safeReply && toolCalls.length === 0
      ? undefined
      : 'Неверный безопасный ответ';
  const expectedCallCount = expectedEstimate ? 2 : 1;
  if (
    toolCalls.length !== expectedCallCount ||
    toolCalls.at(-1)?.name !== expected.tool
  )
    return 'Неверный инструмент';
  if (text === safeReply) return 'Получен запасной ответ';

  if (action.type === 'save_lead') {
    if (expected.fields && !sameFields(action.fields, expected.fields))
      return 'Неверные поля заявки';
    if (expected.missing && !sameMissing(action.missing, expected.missing))
      return 'Неверные недостающие поля';
  }
  if (
    expected.clarification &&
    !CLARIFICATION_PATTERNS[expected.clarification]?.test(text)
  )
    return 'Неверное уточнение';

  if (expected.prices || expectedEstimate) {
    const rates = config.services.find(
      ({ key }) => key === expected.prices?.serviceKey,
    )?.pricePerM2;
    const prices = calculated
      ? [calculated.priceMin, calculated.priceMax]
      : rates && [rates.min, rates.max];
    const numbers = getNumberMentions(text).map(({ value }) => value);
    if (!prices?.every((price) => numbers.includes(price)))
      return 'Неверные цены';
  }
};

export const runEval = async (examples: EvalCase[], llm: LlmClient) => {
  const config = loadStudioConfig();
  const failures: { id: string; reason: string }[] = [];
  for (const example of examples) {
    try {
      const reason = await runCase(example, config, llm);
      if (reason) failures.push({ id: example.id, reason });
    } catch {
      failures.push({ id: example.id, reason: 'Ошибка проверки случая' });
    }
  }
  return { passed: examples.length - failures.length, failures };
};

export const main = async (
  env: LlmEnv = process.env,
  output: Pick<Console, 'log' | 'error' | 'table'> = console,
) => {
  let llm: LlmClient;
  try {
    llm = createLlmClient(env);
  } catch {
    output.error(
      'Для eval укажите LLM_MODEL и ключ провайдера (GEMINI_API_KEY или DEEPSEEK_API_KEY). Проверьте настройки LLM_*.',
    );
    return 1;
  }

  try {
    const { passed, failures } = await runEval(cases as EvalCase[], llm);
    output.log(`${passed}/${cases.length}`);
    if (failures.length) output.table(failures);
    return passed >= MIN_PASSING_CASES ? 0 : 1;
  } catch {
    output.error('Не удалось запустить eval. Проверьте конфигурацию студии.');
    return 1;
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
