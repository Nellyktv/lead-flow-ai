import {
  LEAD_FIELDS,
  type BusinessConfig,
  type LeadField,
  type LeadFields,
} from 'shared';
import ru from './ru.json' with { type: 'json' };

const formatList = new Intl.ListFormat('ru');
const areaNumber = new Intl.NumberFormat('ru', {
  maximumSignificantDigits: 21,
});
const MAX_OWNER_FIELD_LENGTH = 240;

const fill = (template: string, values: Record<string, string>) =>
  template.replace(
    /\{(\w+)\}/gu,
    (placeholder, key: string) => values[key] ?? placeholder,
  );

export const getSafeReply = ({ services }: BusinessConfig) =>
  fill(ru.safeReply, {
    services: formatList.format(services.map(({ title }) => title)),
  });

const getServiceTitle = ({ services }: BusinessConfig, service: string) =>
  services.find(({ key }) => key === service)?.title;

const getMissingFields = (missing: LeadField[]) =>
  fill(ru.incompleteLeadReply, {
    fields: formatList.format(missing.map((field) => ru.leadFields[field])),
  });

export const getLeadReply = (
  config: BusinessConfig,
  { service, areaM2, deadline }: LeadFields,
  missing: LeadField[],
) => {
  if (missing.length)
    return `${getMissingFields(missing)} ${ru.leadAcceptedReply}`;

  const title = service && getServiceTitle(config, service);
  const summary = [
    title?.toLocaleLowerCase('ru'),
    areaM2 !== undefined && fill(ru.area, { area: areaNumber.format(areaM2) }),
    deadline
      ?.replace(/^[А-ЯЁ]/u, (letter) => letter.toLowerCase())
      .replace(/[.!?]+$/u, ''),
  ]
    .filter(Boolean)
    .join(', ');
  const { start, end, timezone } = config.workingHours;
  const hours = fill(ru.leadWorkingHours, {
    start: start.replace(/^0/u, ''),
    end: end.replace(/^0/u, ''),
    zone: timezone === 'Europe/Minsk' ? ru.minskTime : ru.studioTime,
  });
  const confirmation = summary
    ? fill(ru.leadAcceptedSummary, { summary })
    : ru.leadAcceptedReply;
  return `${confirmation} ${hours}`;
};

const formatOwnerField = (
  field: LeadField,
  value: string | number,
  config: BusinessConfig,
) => {
  const text = String(value);
  const title = field === 'service' ? getServiceTitle(config, text) : undefined;
  const characters = Array.from((title ?? text).replace(/\s+/gu, ' ').trim());
  const shortValue =
    characters.length > MAX_OWNER_FIELD_LENGTH
      ? `${characters.slice(0, MAX_OWNER_FIELD_LENGTH).join('')}…`
      : characters.join('');
  return fill(ru.ownerCard.field, {
    label: ru.leadFields[field],
    value:
      field === 'areaM2' ? fill(ru.area, { area: shortValue }) : shortValue,
  });
};

export const getOwnerCardText = (
  config: BusinessConfig,
  fields: LeadFields,
  missing: LeadField[],
) =>
  [
    ru.ownerCard.title,
    ...LEAD_FIELDS.flatMap((field) => {
      const value = fields[field];
      return value === undefined
        ? []
        : [formatOwnerField(field, value, config)];
    }),
    missing.length > 0 && getMissingFields(missing),
  ]
    .filter(Boolean)
    .join('\n');
