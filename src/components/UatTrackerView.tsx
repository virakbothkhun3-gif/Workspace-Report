import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Download,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { AgingStatus, MasterLists, UatTerminal } from '../types/pos';
import {
  PeriodFilterValue,
  createDefaultPeriodFilter,
  extractAvailableYears,
  matchesPeriodFilter,
} from '../utils/dateFilter';
import {
  calculateDaysPending,
  getAgingStatus,
  isUatIncomplete,
} from '../utils/uatHelpers';
import { exportUatToFile } from '../utils/excelSync';
import { ParsedInstallByEntry, parseInstallByEntry } from '../utils/staffEntryHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';

export type UatQuickFilter =
  | 'All'
  | 'Pending > 1 Year'
  | 'No Install Date'
  | 'Returned';

interface UatTrackerViewProps {
  terminals: UatTerminal[];
  masterLists: MasterLists;
  canExport?: boolean;
  quickFilter: UatQuickFilter;
  onQuickFilterChange: (filter: UatQuickFilter) => void;
  vendorFilter: string;
  onClearVendorFilter: () => void;
  onOpenIssueModal: () => void;
  onOpenEditModal: (terminal: UatTerminal) => void;
  onMarkReturned: (terminal: UatTerminal) => void;
  onPromoteToLive: (terminal: UatTerminal) => void;
  onNotifyExport: (message: string) => void;
}

const PAGE_SIZE = 25;

function AgingBadge({ status }: { status: AgingStatus }) {
  const styleMap: Record<AgingStatus, string> = {
    '<= 90 Days': 'bg-emerald-50 text-emerald-700 border-emerald-200',
    '91-180 Days': 'bg-amber-50 text-amber-800 border-amber-200',
    '181-365 Days': 'bg-orange-50 text-orange-800 border-orange-200',
    '> 1 Year': 'bg-red-50 text-red-700 border-red-200',
    'No Install Date': 'bg-amber-50 text-amber-800 border-amber-200',
    Returned: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border whitespace-nowrap ${styleMap[status]}`}
    >
      {status}
    </span>
  );
}

export function UatTrackerView({
  terminals,
  masterLists,
  canExport = true,
  quickFilter,
  onQuickFilterChange,
  vendorFilter,
  onClearVendorFilter,
  onOpenIssueModal,
  onOpenEditModal,
  onMarkReturned,
  onPromoteToLive,
  onNotifyExport,
}: UatTrackerViewProps) {
  const [search, setSearch] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createDefaultPeriodFilter()
  );
  const [dateField, setDateField] = useState<'installDate' | 'returnDate'>('installDate');
  const [page, setPage] = useState(1);

  const staffLookup = useMemo(() => {
    const map = new Map<string, ParsedInstallByEntry>();
    for (const raw of masterLists.installBy ?? []) {
      const parsed = parseInstallByEntry(raw);
      if (parsed.name) {
        map.set(parsed.name.trim().toLowerCase(), parsed);
      }
    }
    return map;
  }, [masterLists.installBy]);

  useEffect(() => {
    setPage(1);
  }, [quickFilter, vendorFilter, search, periodFilter, dateField]);

  const availableYears = useMemo(
    () => extractAvailableYears(terminals.flatMap((t) => [t.installDate, t.returnDate])),
    [terminals]
  );

  const periodFiltered = useMemo(() => {
    if (periodFilter.mode === 'all') return terminals;
    return terminals.filter((t) =>
      matchesPeriodFilter(
        dateField === 'installDate' ? t.installDate : t.returnDate,
        periodFilter
      )
    );
  }, [terminals, periodFilter, dateField]);

  const counts = useMemo(() => {
    let gt1y = 0;
    let noDate = 0;
    let returned = 0;
    for (const t of periodFiltered) {
      const s = getAgingStatus(t);
      if (s === '> 1 Year') gt1y++;
      else if (s === 'No Install Date') noDate++;
      else if (s === 'Returned') returned++;
    }
    return {
      all: periodFiltered.length,
      gt1y,
      noDate,
      returned,
    };
  }, [periodFiltered]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodFiltered.filter((t) => {
      const status = getAgingStatus(t);
      if (quickFilter === 'Pending > 1 Year' && status !== '> 1 Year') return false;
      if (quickFilter === 'No Install Date' && status !== 'No Install Date') return false;
      if (quickFilter === 'Returned' && status !== 'Returned') return false;

      if (
        vendorFilter &&
        t.systemName.toLowerCase() !== vendorFilter.toLowerCase()
      ) {
        return false;
      }

      if (!q) return true;
      const staffEntry = staffLookup.get(t.installBy.trim().toLowerCase());
      return (
        t.serialNumber.toLowerCase().includes(q) ||
        t.terminalName.toLowerCase().includes(q) ||
        t.installBy.toLowerCase().includes(q) ||
        (staffEntry?.staffId ?? '').toLowerCase().includes(q) ||
        t.mid.toLowerCase().includes(q) ||
        t.systemName.toLowerCase().includes(q) ||
        (t.branchCode ?? '').toLowerCase().includes(q) ||
        (t.branchName ?? '').toLowerCase().includes(q)
      );
    });
  }, [periodFiltered, quickFilter, vendorFilter, search, staffLookup]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const filterTabs: Array<{ id: UatQuickFilter; label: string; count: number }> = [
    { id: 'All', label: 'All', count: counts.all },
    { id: 'Pending > 1 Year', label: 'Pending > 1 Year', count: counts.gt1y },
    { id: 'No Install Date', label: 'No Install Date', count: counts.noDate },
    { id: 'Returned', label: 'Returned', count: counts.returned },
  ];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-zinc-200 rounded-[20px] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Serial, Terminal Name, Install By, MID, Branch..."
              className="w-full rounded-full border border-zinc-300 pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canExport}
              onClick={() => {
                if (!canExport) return;
                exportUatToFile(filtered, 'csv', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length} UAT rows to CSV.`);
              }}
              title={
                canExport ? 'Export UAT to CSV' : 'Admin only — operators cannot export data'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => {
                if (!canExport) return;
                exportUatToFile(filtered, 'xlsx', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length} UAT rows to Excel (.xlsx).`);
              }}
              title={
                canExport ? 'Export UAT to XLSX' : 'Admin only — operators cannot export data'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Export XLSX
            </button>
            <button
              type="button"
              onClick={onOpenIssueModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#111111] rounded-full hover:bg-zinc-800 whitespace-nowrap transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              UAT Terminal
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 rounded-full">
            {filterTabs.map((tab) => {
              const active = quickFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onQuickFilterChange(tab.id)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#111111] text-white shadow-sm'
                      : 'text-zinc-600 hover:text-[#111111]'
                  }`}
                >
                  {tab.label}{' '}
                  <span
                    className={`tabular-nums ml-1 ${
                      active ? 'text-zinc-300' : 'text-zinc-500'
                    }`}
                  >
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>

          <PeriodFilterControl
            value={periodFilter}
            onChange={setPeriodFilter}
            availableYears={availableYears}
            dateFieldValue={dateField}
            dateFieldOptions={[
              { value: 'installDate', label: 'Install Date' },
              { value: 'returnDate', label: 'Return Date' },
            ]}
            onDateFieldChange={(next) => setDateField(next as 'installDate' | 'returnDate')}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525b]">
          <div className="flex flex-wrap items-center gap-2">
            {vendorFilter && (
              <button
                type="button"
                onClick={onClearVendorFilter}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2d5c86]/10 text-[#2d5c86] border border-[#2d5c86]/25 font-medium hover:bg-[#2d5c86]/15"
              >
                Vendor: {vendorFilter}
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <span>Highlighted rows indicate missing Install Date or Install By</span>
        </div>
      </div>

      {/* Dense Data Table */}
      <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
                <th className="py-3 px-3 whitespace-nowrap">No.</th>
                <th className="py-3 px-3 whitespace-nowrap">Serial Number</th>
                <th className="py-3 px-3 whitespace-nowrap">MID</th>
                <th className="py-3 px-3 whitespace-nowrap">Terminal Type</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[180px]">Terminal Name</th>
                <th className="py-3 px-3 whitespace-nowrap">System Name</th>
                <th className="py-3 px-3 whitespace-nowrap">POS Test Status</th>
                <th className="py-3 px-3 whitespace-nowrap">POS Type</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[160px]">Testing Reason</th>
                <th className="py-3 px-3 whitespace-nowrap">Integration Method</th>
                <th className="py-3 px-3 whitespace-nowrap">Install Date</th>
                <th className="py-3 px-3 whitespace-nowrap">Return Date</th>
                <th className="py-3 px-3 whitespace-nowrap">Staff ID</th>
                <th className="py-3 px-3 whitespace-nowrap">Install by</th>
                <th className="py-3 px-3 whitespace-nowrap">BRANCH CODE</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[140px]">BRANCHES NAME</th>
                <th className="py-3 px-3 whitespace-nowrap">Telegram Group / Channel</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[180px]">Remarks</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Days Pending</th>
                <th className="py-3 px-3 whitespace-nowrap">Aging Status</th>
                <th className="py-3 px-3 whitespace-nowrap sticky right-0 bg-zinc-50 border-l border-zinc-200 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {pageRows.map((row) => {
                const daysPending = calculateDaysPending(row.installDate, row.returnDate);
                const agingStatus = getAgingStatus(row);
                const incomplete = isUatIncomplete(row);
                const isReturned = agingStatus === 'Returned';
                const staffEntry = staffLookup.get(row.installBy.trim().toLowerCase());

                return (
                  <tr
                    key={row.id}
                    className={`transition-colors ${
                      incomplete
                        ? 'bg-amber-50/70 hover:bg-amber-50'
                        : 'hover:bg-zinc-50'
                    }`}
                  >
                    <td className="py-2.5 px-3 tabular-nums text-zinc-500">{row.no}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#111111] whitespace-nowrap">
                      {row.serialNumber}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-600 whitespace-nowrap">
                      {row.mid || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {row.terminalType}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#111111]">
                      {row.terminalName}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {row.systemName || <span className="text-zinc-400">Unassigned</span>}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {row.posTestStatus}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {row.posType}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600">{row.testingReason || '—'}</td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {row.integrationMethod || '—'}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                      {row.installDate ? (
                        <span className="text-zinc-800">{row.installDate}</span>
                      ) : (
                        <span className="text-red-700 font-medium">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-zinc-700 whitespace-nowrap">
                      {row.returnDate || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-600 whitespace-nowrap">
                      {staffEntry?.staffId || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.installBy ? (
                        <span className="text-zinc-800">{row.installBy}</span>
                      ) : (
                        <span className="text-amber-700 font-medium">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-700 whitespace-nowrap">
                      {row.branchCode || staffEntry?.branchCode || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {row.branchName || staffEntry?.branchName || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                      {row.telegramGroup || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600 max-w-[240px] truncate" title={row.remarks}>
                      {row.remarks || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#111111] whitespace-nowrap">
                      {daysPending !== null ? `${daysPending}d` : '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <AgingBadge status={agingStatus} />
                    </td>
                    <td
                      className={`py-2 px-3 sticky right-0 border-l border-zinc-200 whitespace-nowrap text-right ${
                        incomplete ? 'bg-amber-50/95' : 'bg-white'
                      }`}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenEditModal(row)}
                          className="p-1.5 rounded-full text-zinc-600 hover:text-[#111111] hover:bg-zinc-100"
                          title="Edit UAT row"
                          aria-label={`Edit ${row.terminalName}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!isReturned && (
                          <>
                            <button
                              type="button"
                              onClick={() => onMarkReturned(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                              title="Set Return Date to today"
                            >
                              <Check className="h-3 w-3" />
                              Return
                            </button>
                            <button
                              type="button"
                              onClick={() => onPromoteToLive(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 border border-[#2d5c86]/25 hover:bg-[#2d5c86]/15"
                              title="Promote to Live Terminals and mark Returned"
                            >
                              Promote
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={21} className="py-12 text-center text-sm text-[#52525b]">
                    No UAT terminals match the current search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525b]">
          <div className="tabular-nums">
            Showing{' '}
            <span className="font-medium text-[#111111]">
              {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}
            </span>
            –
            <span className="font-medium text-[#111111]">
              {Math.min(safePage * PAGE_SIZE, filtered.length)}
            </span>{' '}
            of <span className="font-medium text-[#111111]">{filtered.length}</span> UAT rows
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 rounded-full border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="tabular-nums font-medium text-zinc-700">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3.5 py-1.5 rounded-full border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
