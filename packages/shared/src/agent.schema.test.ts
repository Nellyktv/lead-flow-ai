import { describe, expect, it } from 'vitest';
import { agentActionSchema } from './index.js';

describe('agentActionSchema', () => {
  it.each([
    { type: 'ask_clarification', question: 'Какая площадь?' },
    {
      type: 'save_lead',
      fields: { service: 'bathroom', areaM2: 5 },
      missing: ['deadline'],
      reply: 'Принято.',
    },
    { type: 'answer_faq', reply: 'Работаем ежедневно.' },
    { type: 'mark_spam', reply: 'Принимаем заявки на ремонт.' },
  ])('принимает действие $type и сохраняет его поля', (action) => {
    expect(agentActionSchema.parse(action)).toEqual(action);
  });

  it.each([
    { type: 'unknown', reply: 'Принято.' },
    { type: 'save_lead', missing: [], reply: 'Принято.' },
    { type: 'save_lead', fields: {}, missing: ['unknown'], reply: 'Принято.' },
  ])('отклоняет действие вне контракта', (action) => {
    expect(agentActionSchema.safeParse(action).success).toBe(false);
  });
});
