import { LLM_TIMEOUT_MS } from 'shared';
import { z } from 'zod';
import {
  LlmUnavailableError,
  type LlmClient,
  type LlmEnv,
} from './llm.types.js';
import { createCompatibleClient } from './openai-compatible.js';

export * from './llm.types.js';

const LLM_MAX_RETRIES = 2;
const providerSchema = z.enum(['gemini', 'deepseek']);
const requiredText = z.string().trim().min(1);

const getLimit = (value: string | undefined, min: number, max: number) => {
  if (!value?.trim()) return max;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < min || limit > max) {
    throw new LlmUnavailableError('bad_config');
  }
  return limit;
};

export const createLlmClient = (env: LlmEnv): LlmClient => {
  const provider = providerSchema.safeParse(
    env.LLM_PROVIDER?.trim() || 'gemini',
  );
  if (!provider.success) throw new LlmUnavailableError('bad_config');
  const config = {
    gemini: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: env.GEMINI_API_KEY,
    },
    deepseek: {
      baseUrl: 'https://api.deepseek.com',
      apiKey: env.DEEPSEEK_API_KEY,
    },
  }[provider.data];
  const apiKey = requiredText.safeParse(config.apiKey);
  const model = requiredText.safeParse(env.LLM_MODEL);
  if (!apiKey.success || !model.success)
    throw new LlmUnavailableError('bad_config');
  return createCompatibleClient({
    provider: provider.data,
    baseUrl: config.baseUrl,
    apiKey: apiKey.data,
    model: model.data,
    timeoutMs: getLimit(env.LLM_TIMEOUT_MS, 1, LLM_TIMEOUT_MS),
    maxRetries: getLimit(env.LLM_MAX_RETRIES, 0, LLM_MAX_RETRIES),
  });
};
