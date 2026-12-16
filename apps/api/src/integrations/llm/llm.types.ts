import type { z } from 'zod';

export interface LlmEnv {
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  GEMINI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  LLM_TIMEOUT_MS?: string;
  LLM_MAX_RETRIES?: string;
}

export interface LlmTool {
  name: string;
  description: string;
  parameters: z.ZodObject;
}

type LlmMessage =
  | { role: 'user' | 'assistant'; content: string }
  | { role: 'assistant'; toolName: string; args: unknown }
  | { role: 'tool'; toolName: string; content: string };

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools: LlmTool[];
}

export interface LlmResponse {
  toolCall: { name: string; args: unknown } | null;
  text: string | null;
}

export interface LlmClient {
  chat(req: LlmRequest): Promise<LlmResponse>;
}

type LlmErrorReason =
  | 'bad_config'
  | 'invalid_request'
  | 'invalid_response'
  | 'network'
  | 'timeout'
  | 'http_401'
  | 'http_429'
  | 'http_5xx'
  | 'http_error';

export class LlmUnavailableError extends Error {
  constructor(readonly reason: LlmErrorReason) {
    super('Модель недоступна');
    this.name = 'LlmUnavailableError';
  }
}
