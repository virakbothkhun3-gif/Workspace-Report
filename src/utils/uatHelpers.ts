import { AgingStatus, UatTerminal } from '../types/pos';

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMonthLabelFromIso(isoDate: string): string {
  if (!isoDate) return '';
  const date = new Date(isoDate + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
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
