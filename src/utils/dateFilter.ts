import { getTodayIsoDate } from './uatHelpers';

export type PeriodMode = 'all' | 'year' | 'month' | 'day';

export interface PeriodFilterValue {
  mode: PeriodMode;
  year: string;
  month: string;
  day: string;
}

export function createDefaultPeriodFilter(initialYear?: string): PeriodFilterValue {
  const today = getTodayIsoDate();
  const currentYear = today.slice(0, 4);
  const currentMonth = today.slice(0, 7);

  if (initialYear && /^\d{4}$/.test(initialYear)) {
    return {
      mode: 'year',
      year: initialYear,
      month: `${initialYear}-${today.slice(5, 7)}`,
      day: today,
    };
  }

  return {
    mode: 'all',
    year: currentYear,
    month: currentMonth,
    day: today,
  };
}

function toYearMonthKeyFromLabel(label: string | undefined): string {
  if (!label) return '';
  const parsed = new Date(`1 ${label.trim()}`);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }
  const ym = label.trim().match(/^(\d{4})[-/](\d{1,2})/);
  if (ym) {
    return `${ym[1]}-${ym[2].padStart(2, '0')}`;
  }
  return '';
}

export function matchesPeriodFilter(
  isoDate: string | undefined,
  filter: PeriodFilterValue,
  fallbackMonthLabel?: string
): boolean {
  if (filter.mode === 'all') return true;
  const normalized = (isoDate ?? '').trim().replace(/\//g, '-');

  if (normalized) {
    if (filter.mode === 'year') {
      return filter.year ? normalized.startsWith(filter.year) : true;
    }
    if (filter.mode === 'month') {
      return filter.month ? normalized.startsWith(filter.month) : true;
    }
    if (filter.mode === 'day') {
      return filter.day ? normalized.slice(0, 10) === filter.day : true;
    }
    return true;
  }

  const ymKey = toYearMonthKeyFromLabel(fallbackMonthLabel);
  if (!ymKey) return false;
  if (filter.mode === 'year') {
    return filter.year ? ymKey.startsWith(filter.year) : true;
  }
  if (filter.mode === 'month') {
    return filter.month ? ymKey === filter.month : true;
  }
  return false;
}

export function extractAvailableYears(dates: Array<string | undefined>): string[] {
  const years = new Set<string>();
  const currentYear = getTodayIsoDate().slice(0, 4);
  years.add(currentYear);

  for (const d of dates) {
    if (!d) continue;
    const match = d.trim().match(/\b(\d{4})\b/);
    if (match) {
      years.add(match[1]);
    }
  }

  return Array.from(years).sort((a, b) => b.localeCompare(a));
}

export function formatPeriodLabel(filter: PeriodFilterValue): string {
  if (filter.mode === 'all') return 'All Dates';
  if (filter.mode === 'year') return `Year ${filter.year}`;
  if (filter.mode === 'month') {
    const [y, m] = filter.month.split('-');
    if (y && m) {
      const d = new Date(Number(y), Number(m) - 1, 1);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      }
    }
    return filter.month;
  }
  return filter.day;
}
