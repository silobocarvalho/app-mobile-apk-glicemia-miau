const WEEKDAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS_SHORT_PT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats a Date into local YYYY-MM-DD (never UTC to avoid Brazil UTC-3 rollover bugs).
 */
export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Formats a Date into local HH:mm.
 */
export function toTimeString(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Parses local YYYY-MM-DD and HH:mm into epoch milliseconds.
 */
export function combineDateTimeMs(date: string, time: string): number {
  const dateParts = date.split('-').map((p) => Number.parseInt(p, 10));
  const timeParts = time.split(':').map((p) => Number.parseInt(p, 10));
  if (
    dateParts.length !== 3 ||
    dateParts.some((n) => Number.isNaN(n)) ||
    timeParts.length < 2 ||
    Number.isNaN(timeParts[0]) ||
    Number.isNaN(timeParts[1])
  ) {
    return Date.now();
  }
  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

export function isoDateAndTimeToDate(date: string, time: string): Date {
  return new Date(combineDateTimeMs(date, time));
}

export function formatDateShortPtBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateHeadingPtBr(isoDate: string, now: Date = new Date()): string {
  const todayIso = toIsoDate(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayIso = toIsoDate(yesterday);

  if (isoDate === todayIso) {
    return `Hoje · ${formatDateShortPtBr(isoDate)}`;
  }
  if (isoDate === yesterdayIso) {
    return `Ontem · ${formatDateShortPtBr(isoDate)}`;
  }

  const [y, m, d] = isoDate.split('-').map((p) => Number.parseInt(p, 10));
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  const weekday = WEEKDAYS_PT[dt.getDay()] ?? '';
  const monthLabel = MONTHS_SHORT_PT[dt.getMonth()] ?? '';
  return `${weekday}, ${pad2(d)} ${monthLabel} ${y}`;
}

export function formatDateTimePtBr(timestampMs: number): string {
  const dt = new Date(timestampMs);
  return `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}/${dt.getFullYear()} ${pad2(
    dt.getHours()
  )}:${pad2(dt.getMinutes())}`;
}

export function daysAgoIsoDate(daysAgo: number, now: Date = new Date()): string {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  return toIsoDate(target);
}

/**
 * Parses flexible date strings from Google Sheets exports:
 * - "7 / 12 / 26", "07/12/2026", "7-12-26", "2026-12-07"
 */
export function parseFlexibleDate(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;

  // ISO format YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(cleaned);
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    if (isValidCalendarDate(year, month, day)) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
    return null;
  }

  // Brazilian format DD/MM/YY or DD/MM/YYYY (also supports '-')
  const brMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(cleaned);
  if (brMatch) {
    const day = Number.parseInt(brMatch[1], 10);
    const month = Number.parseInt(brMatch[2], 10);
    let year = Number.parseInt(brMatch[3], 10);
    if (brMatch[3].length === 2) {
      year = 2000 + year;
    }
    if (isValidCalendarDate(year, month, day)) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
}

/**
 * Parses flexible time strings: "20:20", "9:05", "19:00:00", "19h20", "08;10".
 */
export function parseFlexibleTime(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace('h', ':')
    .replace(';', ':')
    .replace(/\s+/g, '');
  if (!cleaned) return null;

  const match = /^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/.exec(cleaned);
  if (!match) return null;

  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  return `${pad2(hour)}:${pad2(minute)}`;
}
