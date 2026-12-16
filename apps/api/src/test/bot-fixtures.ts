import { fileURLToPath } from 'node:url';
import { loadBusinessConfig } from 'shared';
import type { LlmResponse } from '../integrations/llm/index.js';

export const botTestConfig = loadBusinessConfig(
  fileURLToPath(new URL('../../../../config/business.json', import.meta.url)),
);

export const TEST_OWNER_ID = '99999991';
export const TEST_SERVICE_TOKEN = 'test-bot-service-token';
export const TEST_AUTH_HEADERS = { 'x-service-token': TEST_SERVICE_TOKEN };
export const TEST_LEAD_TEXT = 'Нужен ремонт санузла 5 м² к марту';
export const TEST_LEAD_FIELDS = {
  service: 'bathroom',
  areaM2: 5,
  deadline: 'к марту',
};

export const testTool = (name: string, args: unknown): LlmResponse => ({
  toolCall: { name, args },
  text: null,
});

export const TEST_SAVE_LEAD = testTool('save_lead', {
  fields: TEST_LEAD_FIELDS,
  missing: [],
  reply: 'Спасибо.',
});
