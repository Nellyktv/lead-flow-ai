import { z } from 'zod';

const MINUTES_PER_HOUR = 60;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = MINUTES_PER_HOUR * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const MAX_WORKING_HOURS = 24 * 365;
export const DAYS_PER_WEEK = 7;

const timeSchema = z
  .string()
  .length(5)
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

const isTimeZone = (timezone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
};

export const workingHoursSchema = z
  .strictObject({
    start: timeSchema,
    end: timeSchema,
    timezone: z.string().refine(isTimeZone),
  })
  .refine(({ start, end }) => start < end, { path: ['end'] });

export type WorkingHours = z.infer<typeof workingHoursSchema>;

const clockToMilliseconds = (time: string): number => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * MS_PER_HOUR + minutes * MS_PER_MINUTE;
};

const getWallTime = (at: number, formatter: Intl.DateTimeFormat): number => {
  const parts = Object.fromEntries(
    formatter.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  const year = Number(parts.year);
  const wallTime = new Date(0);
  wallTime.setUTCFullYear(
    parts.era === 'BC' ? 1 - year : year,
    Number(parts.month) - 1,
    Number(parts.day),
  );
  return wallTime.setUTCHours(
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
};

const getOffset = (at: number, formatter: Intl.DateTimeFormat): number =>
  getWallTime(at, formatter) - at;

const getInstant = (
  wallTime: number,
  formatter: Intl.DateTimeFormat,
): number => {
  const before = wallTime - getOffset(wallTime - MS_PER_DAY, formatter);
  const after = wallTime - getOffset(wallTime + MS_PER_DAY, formatter);
  if (before === after) return before;

  // A repeated clock time uses its first occurrence; a skipped time moves forward.
  const candidates = [before, after].filter(
    (instant) => getWallTime(instant, formatter) === wallTime,
  );
  return candidates.length ? Math.min(...candidates) : Math.max(before, after);
};

const createWallTimeFormatter = (timezone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

export const getLocalDayBounds = (date: string, timezone: string) => {
  const wallTime = Date.parse(`${date}T00:00:00.000Z`);
  const formatter = createWallTimeFormatter(timezone);
  return {
    start: new Date(getInstant(wallTime, formatter)),
    end: new Date(getInstant(wallTime + MS_PER_DAY, formatter)),
  };
};

export const getLocalWeekDays = (now: Date, timezone: string) => {
  const localTime = getWallTime(
    now.getTime(),
    createWallTimeFormatter(timezone),
  );
  const today = Math.floor(localTime / MS_PER_DAY) * MS_PER_DAY;

  return Array.from({ length: DAYS_PER_WEEK }, (_, index) => {
    const daysAgo = DAYS_PER_WEEK - 1 - index;
    const [date] = new Date(today - daysAgo * MS_PER_DAY)
      .toISOString()
      .split('T');
    return { date, ...getLocalDayBounds(date, timezone) };
  });
};

const getSchedule = (at: number, hours: WorkingHours) => {
  const { start, end, timezone } = workingHoursSchema.parse(hours);
  const formatter = createWallTimeFormatter(timezone);
  const day = Math.floor(getWallTime(at, formatter) / MS_PER_DAY) * MS_PER_DAY;
  const startOffset = clockToMilliseconds(start);
  const endOffset = clockToMilliseconds(end);

  return {
    day,
    getInterval: (localDay: number) => ({
      start: getInstant(localDay + startOffset, formatter),
      end: getInstant(localDay + endOffset, formatter),
    }),
  };
};

export const isWorkingTime = (at: Date, hours: WorkingHours): boolean => {
  const timestamp = at.getTime();
  const { day, getInterval } = getSchedule(timestamp, hours);
  const { start, end } = getInterval(day);
  return timestamp >= start && timestamp < end;
};

export const addWorkingHours = (
  from: Date,
  hours: number,
  wh: WorkingHours,
): Date => {
  let timestamp = from.getTime();
  let remaining = hours * MS_PER_HOUR;
  if (
    hours < 0 ||
    hours > MAX_WORKING_HOURS ||
    !Number.isFinite(new Date(timestamp + remaining).getTime())
  ) {
    throw new RangeError('Некорректное количество рабочих часов или дата');
  }
  if (remaining === 0) return new Date(timestamp);

  const { day, getInterval } = getSchedule(timestamp, wh);
  for (let localDay = day; ; localDay += MS_PER_DAY) {
    const { start, end } = getInterval(localDay);
    timestamp = Math.max(timestamp, start);
    const available = end - timestamp;
    if (available <= 0) continue;
    if (remaining <= available) return new Date(timestamp + remaining);

    remaining -= available;
    timestamp = end;
  }
};
