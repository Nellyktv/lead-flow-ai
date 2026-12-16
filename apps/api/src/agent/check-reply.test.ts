import { fileURLToPath } from 'node:url';
import { loadBusinessConfig } from 'shared';
import { describe, expect, it } from 'vitest';
import { getLeadReply, getSafeReply } from '../i18n/replies.js';
import { checkReply } from './check-reply.js';
import { runAgent } from './run-agent.js';

const config = loadBusinessConfig(
  fileURLToPath(new URL('../../../../config/business.json', import.meta.url)),
);
const answer = (
  name: string,
  args: unknown,
  clientText: string,
  businessConfig = config,
) =>
  runAgent({
    config: businessConfig,
    llm: { chat: async () => ({ toolCall: { name, args }, text: null }) },
    history: [{ from: 'client', text: clientText }],
    clarificationsAsked: 0,
  });

describe('проверка ответа клиенту', () => {
  it('принимает пересказ заявки с площадью клиента и часами по Минску', () => {
    const text = 'Нужен ремонт кухни, 10 м², к понедельнику.';
    const reply = getLeadReply(
      config,
      { service: 'kitchen', areaM2: 10, deadline: 'к понедельнику' },
      [],
    );

    expect(reply).toBe(
      'Спасибо, передали заявку: ремонт кухни, 10 м², к понедельнику. Менеджер ответит в рабочее время, с 9:00 до 21:00 по Минску.',
    );
    expect(checkReply(reply, config, [text])).toBe(reply);
    expect(checkReply(reply.replace('10 м²', '99 м²'), config, [text])).toBe(
      getSafeReply(config),
    );
    expect(checkReply(reply.replace('9:00', '8:00'), config, [text])).toBe(
      getSafeReply(config),
    );
  });

  it.each([
    ['Есть ли гарантия?', 'Гарантия 2 года.'],
    ['Когда вы работаете?', 'Работаем с 9 до 21.'],
    ['Нужно к 15 марта', 'Записали пожелание к 15 марта.'],
    ['Мой демо-телефон +00000000037', 'Ваш демо-телефон +00000000037.'],
    ['Площадь 80 м²', 'Указанная площадь — 80 м².'],
    ['80 м², до 500 тысяч', 'Ваш бюджет — до 500 000 ₽.'],
  ])('пропускает обоснованный ответ «%s»', async (text, reply) => {
    await expect(answer('answer_faq', { reply }, text)).resolves.toEqual({
      type: 'answer_faq',
      reply,
    });
  });

  it.each([
    ['Когда закончите?', 'Ремонт займёт две недели.'],
    ['Какие часы работы?', 'Работаем круглосуточно.'],
  ])(
    'пропускает дословный ответ из FAQ на вопрос «%s»',
    async (question, reply) => {
      const businessConfig = { ...config, faq: [{ question, answer: reply }] };
      await expect(
        answer('answer_faq', { reply }, question, businessConfig),
      ).resolves.toEqual({ type: 'answer_faq', reply });
    },
  );

  it('пропускает ответ о стоимости из FAQ без чисел', async () => {
    const faq = config.faq.find(({ question }) =>
      question.includes('стоимость'),
    );
    if (!faq) throw new Error('В конфиге отсутствует FAQ о стоимости');
    await expect(
      answer('answer_faq', { reply: faq.answer }, faq.question),
    ).resolves.toEqual({
      type: 'answer_faq',
      reply: faq.answer,
    });
  });

  it.each([
    ['Ремонт стоит один рубль.', 'Какова стоимость ремонта?'],
    ['Гарантия пожизненная.', 'Есть ли гарантия?'],
    ['Ремонт займёт две недели.', 'Когда закончите?'],
    ['Потребуется один месяц.', 'Когда закончите?'],
    ['Уложимся в десять дней.', 'Когда закончите?'],
    ['Кухня 10 м² займёт всего неделю.', 'Нужна кухня 10 м²'],
    ['Кухня 10 м² за 10 рабочих недель.', 'Нужна кухня 10 м²'],
    ['Сорок тысяч.', 'Сколько стоит ремонт?'],
    ['Кухня 10 м² обойдётся в сорок тысяч.', 'Нужна кухня 10 м²'],
    ['Работаем круглосуточно.', 'Какие часы работы?'],
    ['Без выходных.', 'Когда открыта студия?'],
    ['С девяти до девяти.', 'Какие часы работы?'],
    ['С 21 до 9.', 'Какие часы работы?'],
    ['Работаем с 9 до 21 по воскресеньям.', 'Какие часы работы?'],
    ['Гарантия 15 лет.', 'Нужно к 15 марта'],
    ['Скидка 15%.', 'Нужно к 15 марта'],
    ['Скидка по акции — от 15.', 'Нужно к 15 марта'],
    [
      'Гарантия от студии — пожизненная при площади 10 м².',
      'Нужна кухня 10 м²',
    ],
    ['Цена 15 ₽.', 'Нужно к 15 марта'],
    ['Цена кухни 10 м² — от 15.', 'Кухня 10 м² к 15 марта'],
    ['Цена кухни 10 кв. м — от 15.', 'Кухня 10 м² к 15 марта'],
    ['Работаем с 2 до 30.', 'Когда вы работаете?'],
    ['Работаем с 21 до 9.', 'Когда вы работаете?'],
  ])('отклоняет неподтверждённое условие «%s»', async (reply, text) => {
    await expect(answer('answer_faq', { reply }, text)).resolves.toEqual({
      type: 'answer_faq',
      reply: getSafeReply(config),
    });
  });

  it.each([
    ['answer_faq', { reply: 'Цена 99 ₽.' }, 'Стоимость?'],
    ['answer_faq', { reply: 'Цена 80 ₽.' }, 'Площадь 80 м²'],
    ['answer_faq', { reply: 'Гарантия 21 год.' }, 'Есть ли гарантия?'],
    ['answer_faq', { reply: 'Срок ремонта 2 дня.' }, 'Сколько длится ремонт?'],
    ['ask_clarification', { question: 'Готовы на 99 ₽?' }, 'Нужен ремонт'],
    ['mark_spam', { reply: 'Цена 99 ₽.' }, 'Реклама казино'],
  ] as const)(
    'блокирует постороннее число в %s',
    async (name, args, clientText) => {
      const action = await answer(name, args, clientText);
      expect('reply' in action ? action.reply : action.question).toBe(
        getSafeReply(config),
      );
    },
  );

  it.each([
    ['Нужна кухня 37 м²', { areaM2: 37 }, ['deadline']],
    ['Нужна кухня', {}, ['areaM2', 'deadline']],
  ] as const)(
    'сохраняет площадь только из «%s»',
    async (text, fields, missing) => {
      const reply = 'Заявка принята.';
      const result = await answer(
        'save_lead',
        {
          fields: { service: 'kitchen', areaM2: 48 },
          missing: [],
          reply,
        },
        text,
      );
      expect(result).toEqual({
        type: 'save_lead',
        fields: { service: 'kitchen', ...fields },
        missing,
        reply,
      });
    },
  );

  it('сохраняет разобранную заявку при замене текста с выдуманной ценой', async () => {
    const fields = { service: 'bathroom', areaM2: 5, deadline: 'к марту' };
    await expect(
      answer(
        'save_lead',
        { fields, missing: [], reply: 'Цена 99 ₽.' },
        'Санузел 5 м² к марту',
      ),
    ).resolves.toEqual({
      type: 'save_lead',
      fields,
      missing: [],
      reply: getSafeReply(config),
    });
  });
});
