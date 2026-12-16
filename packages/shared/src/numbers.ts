import type { BusinessConfig } from './config.schema.js';
import type { EstimateResult } from './estimate.js';

const NUMBER_PATTERN =
  /(?<!\d)[+−-]?(?:(?:\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+(?!\d)|\d+)(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?/g;

const DECIMAL_DIGIT = /^\p{Decimal_Number}$/u;
const DIGITS_PER_SET = 10;
const NUMBER_SYMBOLS: Record<string, string> = {
  '٫': '.',
  '٬': '\u00a0',
  '，': ',',
  '．': '.',
  '＋': '+',
  '－': '-',
};
const MULTIPLIERS = [
  { pattern: /^(?:тыс\.?|тысяч(?:[аиуе]|ей|ам|ами|ах)?)(?!\p{L})/iu, power: 3 },
  {
    pattern: /^(?:млн\.?|миллион(?:[ауеы]|ов|ом|ам|ами|ах)?)(?!\p{L})/iu,
    power: 6,
  },
  {
    pattern: /^(?:млрд\.?|миллиард(?:[ауеы]|ов|ом|ам|ами|ах)?)(?!\p{L})/iu,
    power: 9,
  },
];
const RANGE_SEPARATOR = /^\s*(?:-|–|—|−|до)\s*$/iu;

const toAsciiDigit = (digit: string): string => {
  if (digit >= '0' && digit <= '9') return digit;

  const codePoint = digit.codePointAt(0);
  if (codePoint === undefined) return digit;

  // Unicode decimal digits occur in ordered sets of ten, sometimes adjacent.
  let start = codePoint;
  while (DECIMAL_DIGIT.test(String.fromCodePoint(start - 1))) start -= 1;
  return String((codePoint - start) % DIGITS_PER_SET);
};

const normalizeDigits = (text: string): string =>
  text.replace(
    /[\p{Decimal_Number}٫٬，．＋－]/gu,
    (symbol) => NUMBER_SYMBOLS[symbol] ?? toAsciiDigit(symbol),
  );

const parseNumber = (token: string, power = 0): number => {
  const normalized = token
    .replace(/\s/g, '')
    .replace(',', '.')
    .replace('−', '-');
  if (power === 0) return Number(normalized);

  const [mantissa, exponent = '0'] = normalized.split(/[eE]/);
  return Number(`${mantissa}e${Number(exponent) + power}`);
};

export const getNumberMentions = (text: string) => {
  const normalized = normalizeDigits(text);
  const matches = Array.from(
    normalized.matchAll(NUMBER_PATTERN),
    ({ 0: token, index }) => {
      const end = index + token.length;
      const tail = normalized.slice(end).trimStart();
      const power = MULTIPLIERS.find(({ pattern }) =>
        pattern.test(tail),
      )?.power;
      return { token, index, end, power };
    },
  );

  return matches.map(({ token, index: start, end, power }, index) => {
    const next = matches[index + 1];
    const rangeNext =
      next && RANGE_SEPARATOR.test(normalized.slice(end, next.index))
        ? next
        : undefined;
    const prev = matches[index - 1];
    const rangeStart =
      prev && RANGE_SEPARATOR.test(normalized.slice(prev.end, start))
        ? prev.index
        : start;
    const rangeEnd = rangeNext?.end ?? end;
    return {
      value: parseNumber(token, power ?? rangeNext?.power),
      before: normalized.slice(0, rangeStart).trimEnd(),
      after: normalized.slice(rangeEnd).trimStart(),
    };
  });
};

const extractNumbers = (text: string) =>
  getNumberMentions(text).map(({ value }) => value);

export const findUnknownNumbers = (
  text: string,
  allowed: number[],
): number[] => {
  const allowedNumbers = new Set(allowed);
  return extractNumbers(text).filter(
    (number) => !Number.isFinite(number) || !allowedNumbers.has(number),
  );
};

const addNumbers = (value: unknown, numbers: Set<number>): void => {
  if (typeof value === 'number') {
    if (Number.isFinite(value)) numbers.add(value);
    return;
  }

  if (typeof value === 'string') {
    for (const number of extractNumbers(value)) {
      if (Number.isFinite(number)) numbers.add(number);
    }
    return;
  }

  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((entry) => addNumbers(entry, numbers));
  }
};

export const collectAllowedNumbers = (
  config: BusinessConfig,
  clientTexts: string[],
  estimates: EstimateResult[],
): number[] => {
  const numbers = new Set<number>();
  const { name, services, faq, workingHours } = config;
  addNumbers(
    [
      name,
      services.map(({ title, pricePerM2, days }) => [title, pricePerM2, days]),
      faq,
      workingHours,
      estimates,
      clientTexts,
    ],
    numbers,
  );
  return [...numbers];
};
