import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  collectAllowedNumbers,
  findUnknownNumbers,
  loadBusinessConfig,
  type BusinessConfig,
} from 'shared';

const CONFIG: BusinessConfig = {
  name: 'Демо',
  services: [
    {
      key: 'demo',
      title: 'Демо',
      pricePerM2: { min: 13, max: 17 },
      days: { min: 6, max: 8 },
    },
  ],
  faq: [{ question: 'Можно в 14 часов?', answer: 'Гарантия 2 года.' }],
  requiredFields: ['service'],
  workingHours: { start: '09:15', end: '21:45', timezone: 'Europe/Minsk' },
};

describe('проверка чисел в ответе', () => {
  it('проверяет ответ о санузле по конфигу студии', () => {
    const config = loadBusinessConfig(
      fileURLToPath(new URL('../../../config/business.json', import.meta.url)),
    );
    const bathroom = config.services.find(({ key }) => key === 'bathroom');
    if (!bathroom) throw new Error('В конфиге отсутствует санузел');

    const { min, max } = bathroom.pricePerM2;
    const allowed = collectAllowedNumbers(config, [], []);
    const reply = `Гарантия 2 года, 09:00–21:00, ремонт санузла от ${min.toLocaleString('ru-RU')} до ${max.toLocaleString('ru-RU')} ₽`;
    expect(findUnknownNumbers(reply, allowed)).toEqual([]);
    expect(findUnknownNumbers('от 99 000 ₽', allowed)).toEqual([99000]);
  });

  it('распознаёт тысячи с пробелом и возвращает постороннее число', () => {
    expect(findUnknownNumbers('от 150 000 ₽ за 99 дней', [150000])).toEqual([
      99,
    ]);
    expect(findUnknownNumbers('от 150 000 ₽', [150000])).toEqual([]);
  });

  it.each(['９９', '٩٩'])('распознаёт число %s в цене', (digits) => {
    expect(findUnknownNumbers(`Цена ${digits} ₽`, [9])).toEqual([99]);
  });

  it('учитывает множитель в записи цены в тысячах', () => {
    expect(findUnknownNumbers('30 тыс. ₽', [30])).toEqual([30000]);
  });

  it('распознаёт бюджет клиента, записанный в тысячах', () => {
    const allowed = collectAllowedNumbers(CONFIG, ['Бюджет 500 тысяч'], []);
    expect(allowed).toContain(500000);
    expect(findUnknownNumbers('Бюджет 500 000 ₽', allowed)).toEqual([]);
  });

  it('разрешает числа из конфига, каждой оценки и сообщений клиента', () => {
    const estimates = [
      { priceMin: 65, priceMax: 85, daysMin: 11, daysMax: 12 },
      { priceMin: 26, priceMax: 34, daysMin: 7, daysMax: 10 },
    ];

    const allowed = collectAllowedNumbers(
      CONFIG,
      ['80 м²', 'до 150 000 ₽'],
      estimates,
    );
    const reply =
      '13; 17; 6; 8; 14; 2; 9; 15; 21; 45; 65; 85; 11; 12; 26; 34; 7; 10; 80; 150 000; 99';
    expect(findUnknownNumbers(reply, allowed)).toEqual([99]);
  });

  it('не разрешает число 2 из технического имени areaM2', () => {
    const allowed = collectAllowedNumbers(
      { ...CONFIG, faq: [], requiredFields: ['areaM2'] },
      [],
      [],
    );
    expect(findUnknownNumbers('Гарантия 2 года', allowed)).toEqual([2]);
  });
});
