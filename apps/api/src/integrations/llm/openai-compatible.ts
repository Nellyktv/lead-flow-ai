import { z } from 'zod';
import {
  LlmUnavailableError,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
} from './llm.types.js';

interface ClientConfig {
  provider: 'gemini' | 'deepseek';
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
}

const toolCallSchema = z.object({
  type: z.literal('function').optional(),
  function: z.object({ name: z.string().trim().min(1), arguments: z.string() }),
});
const choiceSchema = z.object({
  message: z.object({
    role: z.literal('assistant').optional(),
    content: z.string().nullish(),
    tool_calls: z.array(toolCallSchema).optional(),
  }),
});
const completionSchema = z.object({ choices: z.tuple([choiceSchema]) });

const parseCompletion = (data: unknown): LlmResponse => {
  const { message } = completionSchema.parse(data).choices[0];
  const call = message.tool_calls?.[0]?.function;
  const text = message.content?.trim() || null;
  if (!text && !call) throw new LlmUnavailableError('invalid_response');
  return {
    text,
    toolCall: call
      ? { name: call.name, args: JSON.parse(call.arguments || '{}') }
      : null,
  };
};

const getMessages = ({ system, messages }: LlmRequest) => [
  { role: 'system', content: system },
  ...messages.map((message, index) => {
    const { role } = message;
    if (role === 'assistant' && 'toolName' in message) {
      const { toolName } = message;
      const result = messages[index + 1];
      if (!toolName || result?.role !== 'tool' || result.toolName !== toolName)
        throw new LlmUnavailableError('invalid_request');
      const args = JSON.stringify(message.args);
      if (args === undefined) throw new LlmUnavailableError('invalid_request');
      return {
        role,
        content: null,
        tool_calls: [
          {
            id: 'call_' + index,
            type: 'function',
            function: { name: toolName, arguments: args },
          },
        ],
      };
    }
    if (role === 'tool') {
      const call = messages[index - 1];
      if (
        call?.role !== 'assistant' ||
        !('toolName' in call) ||
        call.toolName !== message.toolName
      )
        throw new LlmUnavailableError('invalid_request');
      return {
        role,
        content: message.content,
        tool_call_id: 'call_' + (index - 1),
      };
    }
    if (role !== 'user' && role !== 'assistant')
      throw new LlmUnavailableError('invalid_request');
    return { role, content: message.content };
  }),
];

const HTTP_UNAUTHORIZED = 401;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR_START = 500;
const HTTP_SERVER_ERROR_END = 600;
const RETRY_DELAY_MS = 500;
const MS_PER_SECOND = 1000;

const getHttpReason = (status: number) => {
  if (status === HTTP_UNAUTHORIZED) return 'http_401';
  if (status === HTTP_TOO_MANY_REQUESTS) return 'http_429';
  if (status >= HTTP_SERVER_ERROR_START && status < HTTP_SERVER_ERROR_END)
    return 'http_5xx';
  return 'http_error';
};

const getRetryDelay = (attempt: number, retryAfter: string | null) => {
  const backoff = RETRY_DELAY_MS * attempt;
  if (!retryAfter) return backoff;
  const delay = /^\d+$/.test(retryAfter)
    ? Number(retryAfter) * MS_PER_SECOND
    : Date.parse(retryAfter) - Date.now();
  return Number.isNaN(delay) ? backoff : Math.max(backoff, delay);
};

const getRequestBody = ({ model, provider }: ClientConfig, req: LlmRequest) => {
  try {
    const deepseek = provider === 'deepseek';
    const target = deepseek ? 'draft-7' : 'openapi-3.0';
    return JSON.stringify({
      model,
      thinking: deepseek ? { type: 'disabled' } : undefined,
      messages: getMessages(req),
      tools: req.tools.length
        ? req.tools.map(({ name, description, parameters }) => ({
            type: 'function',
            function: {
              name,
              description,
              parameters: z.toJSONSchema(parameters, { target }),
            },
          }))
        : undefined,
      tool_choice: req.tools.length ? 'auto' : undefined,
    });
  } catch {
    throw new LlmUnavailableError('invalid_request');
  }
};

export const createCompatibleClient = (config: ClientConfig): LlmClient => ({
  async chat(req) {
    const { baseUrl, apiKey, timeoutMs, maxRetries } = config;
    const controller = new AbortController();
    const deadline = Date.now() + timeoutMs;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const checkDeadline = (delayMs = 0) => {
      if (controller.signal.aborted || delayMs >= deadline - Date.now())
        throw new LlmUnavailableError('timeout');
    };
    try {
      const body = getRequestBody(config, req);
      for (let attempt = 0; ; attempt++) {
        checkDeadline();
        const response = await fetch(baseUrl + '/chat/completions', {
          method: 'POST',
          redirect: 'error',
          signal: controller.signal,
          headers: {
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
          },
          body,
        }).catch(() => {
          throw new LlmUnavailableError('network');
        });
        if (response.ok) {
          let completion: LlmResponse;
          try {
            completion = parseCompletion(await response.json());
          } catch {
            throw new LlmUnavailableError('invalid_response');
          }
          checkDeadline();
          return completion;
        }

        const reason = getHttpReason(response.status);
        await response.body?.cancel();
        if (
          attempt >= maxRetries ||
          (reason !== 'http_429' && reason !== 'http_5xx')
        )
          throw new LlmUnavailableError(reason);

        const delay = getRetryDelay(
          attempt + 1,
          response.headers.get('Retry-After'),
        );
        checkDeadline(delay);
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    } catch (error) {
      checkDeadline();
      if (error instanceof LlmUnavailableError) throw error;
      throw new LlmUnavailableError('network');
    } finally {
      clearTimeout(timer);
    }
  },
});
