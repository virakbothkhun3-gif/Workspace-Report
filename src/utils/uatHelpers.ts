import { AgingStatus, UatTerminal } from '../types/pos';

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function formatMonthYear(year: number, month1Based: number): string {
  if (month1Based < 1 || month1Based > 12 || year < 1900 || year > 2200) return '';
  return `${SHORT_MONTH_NAMES[month1Based - 1]} ${year}`;
}

function parseYearMonthFromDateStr(dateStr: string): { year: number; month: number } | null {
  const s = dateStr.trim();
  if (!s) return null;

  // YYYY-MM-DD, YYYY/MM/DD, YYYY-MM, YYYY/MM, or ISO timestamp
  const ymd = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?(?:[T\s].*)?$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // DD/MM/YYYY or DD-MM-YYYY (or MM/DD/YYYY when second part > 12)
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12) return { year, month };
  }

  return null;
}

export function getMonthLabelFromIso(isoDate: string): string {
  if (!isoDate) return '';
  const ym = parseYearMonthFromDateStr(isoDate);
  if (ym) {
    return formatMonthYear(ym.year, ym.month);
  }
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return formatMonthYear(date.getFullYear(), date.getMonth() + 1);
}

export function normalizeLiveMonthLabel(rawMonth: unknown, integratedDate?: string): string {
  // Prefer Integrated Date whenever valid so Month always matches the integration date
  if (integratedDate && integratedDate.trim()) {
    const fromIntegrated = getMonthLabelFromIso(integratedDate);
    if (fromIntegrated) return fromIntegrated;
  }

  if (rawMonth === null || rawMonth === undefined || rawMonth === '') return '';

  if (rawMonth instanceof Date && !Number.isNaN(rawMonth.getTime())) {
    return formatMonthYear(rawMonth.getFullYear(), rawMonth.getMonth() + 1);
  }

  const fallbackYearMatch = (integratedDate ?? '').match(/\b(20\d{2}|19\d{2})\b/);
  const fallbackYear = fallbackYearMatch ? Number(fallbackYearMatch[1]) : null;

  // Excel serial date number (e.g. 46023)
  if (typeof rawMonth === 'number') {
    if (rawMonth > 20000 && rawMonth < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(rawMonth) * 86400000);
      return formatMonthYear(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    if (Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12) {
      return fallbackYear
        ? formatMonthYear(fallbackYear, rawMonth)
        : SHORT_MONTH_NAMES[rawMonth - 1];
    }
  }

  const str = String(rawMonth).trim();
  if (!str) return '';

  // Numeric string: Excel serial or 1..12
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num > 20000 && num < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
      return formatMonthYear(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    if (Number.isInteger(num) && num >= 1 && num <= 12) {
      return fallbackYear ? formatMonthYear(fallbackYear, num) : SHORT_MONTH_NAMES[num - 1];
    }
  }

  // ISO / YYYY-MM / DD/MM/YYYY
  const ymFromDate = parseYearMonthFromDateStr(str);
  if (ymFromDate) {
    return formatMonthYear(ymFromDate.year, ymFromDate.month);
  }

  // MM/YYYY or MM-YYYY
  const my = str.match(/^(\d{1,2})[-/](\d{2,4})$/);
  if (my) {
    const month = Number(my[1]);
    let year = Number(my[2]);
    if (year < 100) year += 2000;
    const formatted = formatMonthYear(year, month);
    if (formatted) return formatted;
  }

  // "Jan 2026", "Jan-26", "January 2026", "2026 Jan", "26-Jan"
  const mTextYear = str.match(/^([A-Za-z]+)[-\s,/]+(\d{2,4})$/);
  if (mTextYear) {
    const month = MONTH_NAME_MAP[mTextYear[1].toLowerCase()];
    let year = Number(mTextYear[2]);
    if (year < 100) year += 2000;
    if (month) {
      const formatted = formatMonthYear(year, month);
      if (formatted) return formatted;
    }
  }

  const yearTextM = str.match(/^(\d{2,4})[-\s,/]+([A-Za-z]+)$/);
  if (yearTextM) {
    let year = Number(yearTextM[1]);
    if (year < 100) year += 2000;
    const month = MONTH_NAME_MAP[yearTextM[2].toLowerCase()];
    if (month) {
      const formatted = formatMonthYear(year, month);
      if (formatted) return formatted;
    }
  }

  // Month name only ("Jan", "January")
  const monthOnly = MONTH_NAME_MAP[str.toLowerCase()];
  if (monthOnly) {
    return fallbackYear
      ? formatMonthYear(fallbackYear, monthOnly)
      : SHORT_MONTH_NAMES[monthOnly - 1];
  }

  // Fallback JS Date string (e.g. "Thu Jan 01 2026 00:00:00 GMT+0000 ...")
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return formatMonthYear(parsed.getFullYear(), parsed.getMonth() + 1);
  }

  return str.slice(0, 30);
}

export function calculateDaysPending(installDate: string, returnDate: string): number | null {
  if (returnDate && returnDate.trim() !== '') {
    if (!installDate || installDate.trim() === '') return 0;
    const start = new Date(installDate + 'T00:00:00').getTime();
    const end = new Date(returnDate + 'T00:00:00').getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) return 0;
    return Math.max(0, Math.floor((end - start) / 86400000));
  }
  if (!installDate || installDate.trim() === '') return null;
  const start = new Date(installDate + 'T00:00:00').getTime();
  if (Number.isNaN(start)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.floor((today.getTime() - start) / 86400000));
}

export function getAgingStatus(terminal: Pick<UatTerminal, 'installDate' | 'returnDate'>): AgingStatus {
  if (terminal.returnDate && terminal.returnDate.trim() !== '') {
    return 'Returned';
  }
  if (!terminal.installDate || terminal.installDate.trim() === '') {
    return 'No Install Date';
  }
  const days = calculateDaysPending(terminal.installDate, terminal.returnDate);
  if (days === null) return 'No Install Date';
  if (days <= 90) return '<= 90 Days';
  if (days <= 180) return '91-180 Days';
  if (days <= 365) return '181-365 Days';
  return '> 1 Year';
}

export function isUatIncomplete(terminal: UatTerminal): boolean {
  if (terminal.returnDate && terminal.returnDate.trim() !== '') return false;
  return !terminal.installDate?.trim() || !terminal.installBy?.trim();
}
