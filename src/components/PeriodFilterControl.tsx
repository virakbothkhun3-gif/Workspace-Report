import { Calendar, X } from 'lucide-react';
import { PeriodFilterValue, PeriodMode, formatPeriodLabel } from '../utils/dateFilter';
import { getTodayIsoDate } from '../utils/uatHelpers';

interface DateFieldOption {
  value: string;
  label: string;
}

interface PeriodFilterControlProps {
  value: PeriodFilterValue;
  onChange: (next: PeriodFilterValue) => void;
  availableYears: string[];
  dateFieldValue?: string;
  dateFieldOptions?: DateFieldOption[];
  onDateFieldChange?: (field: string) => void;
  compact?: boolean;
}

const MODES: Array<{ id: PeriodMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'year', label: 'Year' },
  { id: 'month', label: 'Month' },
  { id: 'day', label: 'Day' },
];

export function PeriodFilterControl({
  value,
  onChange,
  availableYears,
  dateFieldValue,
  dateFieldOptions,
  onDateFieldChange,
  compact = false,
}: PeriodFilterControlProps) {
  const today = getTodayIsoDate();
  const currentYear = today.slice(0, 4);
  const currentMonth = today.slice(0, 7);

  const yearOptions = availableYears.includes(value.year)
    ? availableYears
    : [value.year, ...availableYears].filter(Boolean).sort((a, b) => b.localeCompare(a));

  const handleModeChange = (mode: PeriodMode) => {
    onChange({
      ...value,
      mode,
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 max-w-full">
      {dateFieldOptions && dateFieldOptions.length > 0 && onDateFieldChange && (
        <select
          value={dateFieldValue}
          onChange={(e) => onDateFieldChange(e.target.value)}
          aria-label="Date field to filter by"
          className="min-h-[38px] rounded-full px-3.5 py-1.5 text-xs bg-white/85 hover:bg-white dark:bg-[#102d48]/85 dark:hover:bg-[#15395b] backdrop-blur-md text-zinc-700 dark:text-[#dcebf7] font-medium shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
        >
          {dateFieldOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              By: {opt.label}
            </option>
          ))}
        </select>
      )}

      <div
        className="inline-flex items-center p-0.5 bg-[#B7D7EA]/45 dark:bg-white/[0.07] backdrop-blur-md rounded-full max-w-full overflow-x-auto cards-scroller"
        role="group"
        aria-label="Period granularity"
      >
        <Calendar className="h-3.5 w-3.5 text-[#436a89] dark:text-[#8db2cf] ml-2.5 mr-1.5 shrink-0" />
        {MODES.map((m) => {
          const active = value.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeChange(m.id)}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-full transition-all whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.3)]'
                  : 'text-[#436a89] hover:text-[#12334f] dark:text-[#9cbcd4] dark:hover:text-white'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {value.mode === 'year' && (
        <div className="inline-flex items-center gap-1.5">
          <select
            value={value.year}
            onChange={(e) => onChange({ ...value, year: e.target.value })}
            aria-label="Select year"
            className="rounded-full px-3.5 py-1.5 text-xs bg-white/85 hover:bg-white dark:bg-[#102d48]/85 dark:hover:bg-[#15395b] backdrop-blur-md text-[#111111] dark:text-[#e6f1fa] font-medium tabular-nums shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          {value.year !== currentYear && (
            <button
              type="button"
              onClick={() => onChange({ ...value, year: currentYear })}
              className="px-2.5 py-1.5 text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 dark:text-[#8ec6ec] dark:bg-[#4893C6]/20 rounded-full hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/30 whitespace-nowrap transition-colors"
            >
              This Year
            </button>
          )}
        </div>
      )}

      {value.mode === 'month' && (
        <div className="inline-flex items-center gap-1.5">
          <input
            type="month"
            value={value.month}
            onChange={(e) => {
              if (e.target.value) {
                onChange({ ...value, month: e.target.value });
              }
            }}
            aria-label="Select month"
            className="rounded-full px-3.5 py-1 text-xs bg-white/85 hover:bg-white dark:bg-[#102d48]/85 dark:hover:bg-[#15395b] backdrop-blur-md text-[#111111] dark:text-[#e6f1fa] font-medium tabular-nums shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
          />
          {value.month !== currentMonth && (
            <button
              type="button"
              onClick={() => onChange({ ...value, month: currentMonth })}
              className="px-2.5 py-1.5 text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 dark:text-[#8ec6ec] dark:bg-[#4893C6]/20 rounded-full hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/30 whitespace-nowrap transition-colors"
            >
              This Month
            </button>
          )}
        </div>
      )}

      {value.mode === 'day' && (
        <div className="inline-flex items-center gap-1.5">
          <input
            type="date"
            value={value.day}
            onChange={(e) => {
              if (e.target.value) {
                onChange({ ...value, day: e.target.value });
              }
            }}
            aria-label="Select day"
            className="rounded-full px-3.5 py-1 text-xs bg-white/85 hover:bg-white dark:bg-[#102d48]/85 dark:hover:bg-[#15395b] backdrop-blur-md text-[#111111] dark:text-[#e6f1fa] font-medium tabular-nums shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
          />
          {value.day !== today && (
            <button
              type="button"
              onClick={() => onChange({ ...value, day: today })}
              className="px-2.5 py-1.5 text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 dark:text-[#8ec6ec] dark:bg-[#4893C6]/20 rounded-full hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/30 whitespace-nowrap transition-colors"
            >
              Today
            </button>
          )}
        </div>
      )}

      {value.mode !== 'all' && !compact && (
        <button
          type="button"
          onClick={() => onChange({ ...value, mode: 'all' })}
          title={`Clear period filter (${formatPeriodLabel(value)})`}
          aria-label="Clear period filter"
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:text-[#111111] dark:text-[#8db2cf] dark:hover:text-white rounded-full hover:bg-white/60 dark:hover:bg-white/10 whitespace-nowrap"
        >
          <X className="h-3.5 w-3.5" />
          All Dates
        </button>
      )}
    </div>
  );
}
