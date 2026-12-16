import {
  collectAllowedNumbers,
  getNumberMentions,
  type BusinessConfig,
  type EstimateResult,
} from 'shared';
import { getSafeReply } from '../i18n/replies.js';
import { containsInstructions } from './prompt.js';

type Mention = ReturnType<typeof getNumberMentions>[number];

const MAX_AREA_M2 = 1_000;
const splitClauses = (text: string) =>
  text
    .split(
      /(?<=[.!?])(?<!кв\.|кв\.?\s+м\.)\s+|[;\r\n]+|(?<!\p{Nd}),|,(?!\p{Nd})/iu,
    )
    .map((clause) => clause.trim())
    .filter(Boolean);
const getMentions = (text: string) =>
  getNumberMentions(text.replace(/м2(?![\p{L}\d])/giu, 'м²'));
const clauseBefore = (before: string) => {
  const parts = before.split(/\s[—–]\s/u);
  // Тире после уже названного числа может открывать следующую часть фразы.
  const boundary = parts
    .slice(0, -1)
    .findLastIndex((part) => /\p{Nd}/u.test(part));
  if (boundary === -1) return before;

  const afterNumber = parts[boundary].split(/\p{Nd}+/u).at(-1);
  return [afterNumber, ...parts.slice(boundary + 1)].join(' ');
};

const isArea = ({ after, before }: Mention) =>
  /^(?:м²|кв\.|кв\s*м|квадрат\p{L}*|метр(?:а|ов)?)(?![\p{L}\d])/iu.test(
    after,
  ) || /площад[ьи]\s*[:—–-]?$/iu.test(before);
const isBudget = ({ before }: Mention) =>
  /бюджет\s*[:—–-]?\s*(?:до|около|от)?$/iu.test(before);
const PRICE_CUE =
  /(?<!\p{L})(?:цен[ауые]|стоимост[ьи]|стоить|стоит|обойд[её]тся)(?!\p{L})/iu;
const PRICE_AMOUNT =
  /^(?:\s+(?:вашего|ремонта|работ|услуги|составит|будет|равна))*\s*[:—–-]?\s*(?:в|от|до|около)?$/iu;
const PRICE_AFTER_DESCRIPTION =
  /^\s*(?:\p{L}+\s+)*(?:\d+(?:[.,]\d+)?\s*(?:м²|кв\.?(?:\s*м[².]?)?|метр(?:а|ов)?)\s*)?[:—–-]\s*(?:в|от|до|около)?$/iu;
const isMoney = (mention: Mention) => {
  if (/^(?:₽|руб|р\.|тыс|млн|млрд|миллион|миллиард)/iu.test(mention.after))
    return true;
  if (isArea(mention)) return false;

  const [, ...contexts] = mention.before.split(PRICE_CUE);
  const context = contexts.at(-1);
  return (
    context !== undefined &&
    (PRICE_AMOUNT.test(context) || PRICE_AFTER_DESCRIPTION.test(context))
  );
};
const TIME_UNITS = [
  /^(?:дн|ден|сут)/iu,
  /^недел/iu,
  /^месяц/iu,
  /^(?:год|лет)/iu,
];
const TIME_QUALIFIER = /^(?:рабочи\p{L}*|календарн\p{L}*)\s+/iu;
const timeUnit = (after: string) =>
  TIME_UNITS.find((pattern) => pattern.test(after.replace(TIME_QUALIFIER, '')));
const unit = ({ after }: Mention) => timeUnit(after);
const isWarranty = ({ before }: Mention) =>
  /гаранти[^.!?]*$/iu.test(clauseBefore(before));
const isDiscount = ({ before, after }: Mention) =>
  /^(?:%|процент)/iu.test(after) ||
  /скидк[^.!?]*$/iu.test(clauseBefore(before));

export const clientAreas = (texts: string[]): number[] =>
  texts
    .flatMap(splitClauses)
    .flatMap(getMentions)
    .filter(
      (mention) =>
        mention.value > 0 &&
        mention.value <= MAX_AREA_M2 &&
        isArea(mention) &&
        !isMoney(mention) &&
        !isDiscount(mention) &&
        !unit(mention),
    )
    .map(({ value }) => value);

const BUSINESS_CLAIM =
  /гаранти|скидк|стоимост|стоит|стоить|цен[аеуьы]|обойд[её]тся|[₽%]|процент|тысяч|миллион|миллиард|(?<!\p{L})(?:руб(?:л\p{L}*)?|р\.|тыс|млн|млрд)(?!\p{L})/iu;
const REPAIR_DURATION_CLAIM =
  /срок ремонта|срок работ|завершим|закончим|сделаем за|займ[её]т|потребуется|уложимся/iu;
const RELATIVE_DURATION_CLAIM =
  /(?:за|через|в течение)\s+(?:недел|месяц|день|сутки)/iu;
const DURATION_WORD =
  /(?<!\p{L})(?:недел\p{L}*|месяц\p{L}*|день|дн[яию]|дней|сутки|суток)(?!\p{L})/iu;
const DIGIT_DURATION =
  /\p{Nd}\s*(?:(?:рабочи\p{L}*|календарн\p{L}*)\s+)?(?:недел\p{L}*|месяц\p{L}*|день|дн[яию]|дней|сутки|суток)(?!\p{L})/giu;
const FAQ_ONLY_CLAIM = /бесплатн|бессрочн|пожизненн/iu;
const NUMBER_WORD =
  /(?<!\p{L})(?:ноль|нул\p{L}*|один|одн[аоу]|одн(?:ого|ому|ой|им|их)|дв(?:а|е|ое|ух|ум|умя)|тр(?:и|ое|[её]х|[её]м|емя)|четыр\p{L}*|пят\p{L}*|шест\p{L}*|сем(?:ь|и|ью|надцат\p{L}*|ьдесят\p{L}*|ьсот\p{L}*)|вос(?:ем\p{L}*|ьм\p{L}*)|девят\p{L}*|девяност\p{L}*|десят\p{L}*|одиннадцат\p{L}*|двенадцат\p{L}*|тринадцат\p{L}*|двадцат\p{L}*|тридцат\p{L}*|сорок[а]?|ст[оа]|сот\p{L}*|дв[еух]+ст\p{L}*|тр[иеё]ст\p{L}*|тысяч\p{L}*|миллион\p{L}*|миллиард\p{L}*|полтор\p{L}*|половин\p{L}*|пар[ауые]|нескольк\p{L}*)(?!\p{L})/iu;
const DIGIT_WITH_SCALE = /\p{Nd}\s*(?:тысяч|миллион|миллиард)\p{L}*/giu;
const HOURS_CLAIM =
  /работаем|открыт[ыа]|часы работы|рабочие часы|режим работы/iu;
const HOURS_QUALIFIER =
  /круглосуточ|без\s+выходн|24\s*\/\s*7|\b24[- ]часов|по будням|по выходным/iu;
const WEEKDAY =
  /понедельник|вторник|сред[ауеы]|четверг|пятниц|суббот|воскресень/iu;
const WEEKDAY_SCHEDULE =
  /(?<!\p{L})(?:по|только\s+в|с)\s+(?:понедельник|вторник|сред[ауеы]|четверг|пятниц|суббот|воскресень)/iu;
const CLOCK_WORDS =
  /(?<!\p{L})с\s+(\p{L}+|\d{1,2})(?:\s+(?:утра|дня|вечера|ночи))?\s+до\s+(\p{L}+|\d{1,2})(?![\p{L}\d:])/giu;
const HOURS_RANGE =
  /(?<![\d:])(\d{1,2}(?::\d{2})?)\s*(?:до|[–—-])\s*(\d{1,2}(?::\d{2})?)(?![\d:])/giu;
const NON_CLOCK_UNIT = /^(?:₽|руб|тыс|млн|млрд|м²|кв\.?|метр)/iu;
const clock = (value: string) => {
  const [hours, minutes = '00'] = value.split(':');
  return `${hours.padStart(2, '0')}:${minutes}`;
};
const isClockWord = (value: string) => NUMBER_WORD.test(value);
const isClockEndpoint = (value: string) =>
  /^\d+$/u.test(value) || isClockWord(value);
const hasWrittenHours = (clause: string) =>
  Array.from(clause.matchAll(CLOCK_WORDS)).some(
    ([, start, end]) =>
      (isClockWord(start) && isClockEndpoint(end)) ||
      (isClockWord(end) && isClockEndpoint(start)),
  );

export const isClientDeadline = (text: string) =>
  splitClauses(text).length === 1 &&
  !BUSINESS_CLAIM.test(text) &&
  !FAQ_ONLY_CLAIM.test(text) &&
  !REPAIR_DURATION_CLAIM.test(text) &&
  !HOURS_CLAIM.test(text) &&
  !HOURS_QUALIFIER.test(text);

const verifiedHours = (
  clause: string,
  { start, end }: BusinessConfig['workingHours'],
) => {
  if (
    HOURS_QUALIFIER.test(clause) ||
    WEEKDAY_SCHEDULE.test(clause) ||
    hasWrittenHours(clause)
  )
    return false;
  const ranges = Array.from(clause.matchAll(HOURS_RANGE)).filter((match) => {
    const after = clause.slice(match.index + match[0].length).trimStart();
    return !NON_CLOCK_UNIT.test(after) && !timeUnit(after);
  });
  const claimsHours =
    HOURS_CLAIM.test(clause) ||
    ranges.some(({ index }) => {
      const before = clause.slice(0, index).trim();
      return !before || /(?:^|\s)с$/iu.test(before);
    });
  if (!claimsHours) return true;

  if (WEEKDAY.test(clause)) return false;
  return (
    ranges.length > 0 &&
    ranges.every(([, from, to]) => clock(from) === start && clock(to) === end)
  );
};

const repeatsClientNumber = (mention: Mention, client: Mention[]) => {
  if (isWarranty(mention) || isDiscount(mention) || unit(mention)) return false;
  return client.some((source) => {
    if (source.value !== mention.value) return false;
    if (isBudget(mention)) return isBudget(source) || isMoney(source);
    if (isMoney(mention)) return false;
    return !isArea(mention) || isArea(source);
  });
};

export const checkReply = (
  text: string,
  config: BusinessConfig,
  clientTexts: string[],
  estimates: EstimateResult[] = [],
): string => {
  const safeReply = getSafeReply(config);
  if (containsInstructions(text)) return safeReply;

  const trusted = new Set(collectAllowedNumbers(config, [], estimates));
  const client = clientTexts.flatMap(splitClauses).flatMap(getMentions);
  const faqClauses = config.faq.flatMap(({ answer }) => splitClauses(answer));
  const faq = faqClauses.flatMap(getMentions);
  const prices = [
    ...config.services.flatMap(({ pricePerM2 }) => [
      pricePerM2.min,
      pricePerM2.max,
    ]),
    ...estimates.flatMap(({ priceMin, priceMax }) => [priceMin, priceMax]),
    ...faq.filter(isMoney).map(({ value }) => value),
  ];
  const days = config.services.flatMap(({ days }) => [days.min, days.max]);
  for (const clause of splitClauses(text)) {
    if (faqClauses.includes(clause)) continue;

    const mentions = getMentions(clause);
    if (!verifiedHours(clause, config.workingHours)) return safeReply;
    const commercial = BUSINESS_CLAIM.test(clause);
    const duration =
      REPAIR_DURATION_CLAIM.test(clause) ||
      RELATIVE_DURATION_CLAIM.test(clause);
    if (FAQ_ONLY_CLAIM.test(clause)) return safeReply;
    if (
      (commercial || duration || DURATION_WORD.test(clause)) &&
      NUMBER_WORD.test(clause.replace(DIGIT_WITH_SCALE, ''))
    )
      return safeReply;
    if (!clause.endsWith('?')) {
      const numericDuration = mentions.some(unit);
      if (commercial && !mentions.length) return safeReply;
      if (duration && !numericDuration) return safeReply;
      if (
        (duration || numericDuration) &&
        DURATION_WORD.test(clause.replace(DIGIT_DURATION, ''))
      )
        return safeReply;
    }

    for (const mention of mentions) {
      const { value } = mention;
      const matchingFaq = faq.filter((source) => source.value === value);
      if (isMoney(mention) && !isBudget(mention) && !prices.includes(value))
        return safeReply;
      if (isDiscount(mention) && !matchingFaq.some(isDiscount))
        return safeReply;
      if (isWarranty(mention) || unit(mention)) {
        const fromFaq = matchingFaq.some(
          (source) =>
            isWarranty(mention) === isWarranty(source) &&
            unit(mention) === unit(source),
        );
        if (
          !fromFaq &&
          (isWarranty(mention) ||
            unit(mention) !== TIME_UNITS[0] ||
            !days.includes(value))
        )
          return safeReply;
      }
      if (
        !Number.isFinite(value) ||
        (!trusted.has(value) && !repeatsClientNumber(mention, client))
      )
        return safeReply;
    }
  }
  return text;
};
