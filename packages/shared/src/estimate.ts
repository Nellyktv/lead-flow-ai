import type { BusinessConfig } from './config.schema.js';

const PRICE_DECIMAL_PLACES = 2;

export interface EstimateResult {
  priceMin: number;
  priceMax: number;
  daysMin: number;
  daysMax: number;
}

export const estimate = (
  config: BusinessConfig,
  serviceKey: string,
  areaM2: number,
): EstimateResult | null => {
  if (!Number.isFinite(areaM2) || areaM2 <= 0) return null;

  const service = config.services.find(({ key }) => key === serviceKey);
  if (!service) return null;

  const priceMin = service.pricePerM2.min * areaM2;
  const priceMax = service.pricePerM2.max * areaM2;
  if (!Number.isFinite(priceMax)) return null;

  return {
    priceMin: Number(priceMin.toFixed(PRICE_DECIMAL_PLACES)),
    priceMax: Number(priceMax.toFixed(PRICE_DECIMAL_PLACES)),
    daysMin: service.days.min,
    daysMax: service.days.max,
  };
};
