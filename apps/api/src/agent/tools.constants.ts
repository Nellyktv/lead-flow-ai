import { agentActionSchema } from 'shared';
import { z } from 'zod';
import type { LlmTool } from '../integrations/llm/index.js';

const DESCRIPTIONS = {
  ask_clarification: 'Задай один вопрос о недостающем обязательном поле.',
  save_lead:
    'Сохрани заявку, когда собраны обязательные поля или исчерпан лимит уточнений.',
  answer_faq: 'Ответь на вопрос о студии, тарифах или результате расчёта.',
  mark_spam: 'Отметь постороннюю рекламу или спам.',
};

export const estimateArgsSchema = z.strictObject({
  serviceKey: z.string().min(1),
  areaM2: z.number().positive(),
});

const ACTION_TOOLS = agentActionSchema.options.map((action) => {
  const { type, ...args } = action.shape;
  const name = type.value;
  return {
    name,
    description: DESCRIPTIONS[name],
    parameters: z.strictObject(args),
  };
});

export const TOOLS: LlmTool[] = [
  ...ACTION_TOOLS,
  {
    name: 'estimate',
    description:
      'Рассчитай общую стоимость, только если клиент спрашивает цену ремонта для своей площади.',
    parameters: estimateArgsSchema,
  },
];
