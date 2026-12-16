import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { businessConfigSchema, estimate, loadBusinessConfig } from './index.js';

const CONFIG_PATH = fileURLToPath(
  new URL('../../../config/business.json', import.meta.url),
);

describe('конфиг студии', () => {
  it('содержит четыре услуги, пять FAQ и обязательные поля заявки', () => {
    const config = loadBusinessConfig(CONFIG_PATH);

    expect(businessConfigSchema.safeParse(config).success).toBe(true);
    expect(config.services).toHaveLength(4);
    expect(config.faq).toHaveLength(5);
    expect([...config.requiredFields].sort()).toEqual([
      'areaM2',
      'deadline',
      'service',
    ]);
    expect(config.workingHours).toEqual({
      start: '09:00',
      end: '21:00',
      timezone: 'Europe/Minsk',
    });
  });

  it('отклоняет конфиг без услуг', () => {
    const config = { ...loadBusinessConfig(CONFIG_PATH) };
    expect(
      businessConfigSchema.safeParse({ ...config, services: undefined })
        .success,
    ).toBe(false);
  });
});

describe('estimate', () => {
  it.each([5, 4.1])(
    'считает обе цены санузла для %s м² и сохраняет сроки',
    (area) => {
      const config = loadBusinessConfig(CONFIG_PATH);
      const bathroom = config.services.find(({ key }) => key === 'bathroom');
      if (!bathroom) throw new Error('В конфиге отсутствует санузел');

      expect(estimate(config, bathroom.key, area)).toEqual({
        priceMin: Number((bathroom.pricePerM2.min * area).toFixed(2)),
        priceMax: Number((bathroom.pricePerM2.max * area).toFixed(2)),
        daysMin: bathroom.days.min,
        daysMax: bathroom.days.max,
      });
    },
  );

  it.each([
    ['unknown-service', 5],
    ['bathroom', 0],
    ['bathroom', -1],
  ] as const)('возвращает null для %s с площадью %s', (key, area) => {
    expect(estimate(loadBusinessConfig(CONFIG_PATH), key, area)).toBeNull();
  });
});
