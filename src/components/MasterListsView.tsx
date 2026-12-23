import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import { Check, Download, FileSpreadsheet, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { MasterListKey, MasterLists } from '../types/pos';
import {
  exportStaffToFile,
  parseStaffListFile,
  parseStaffNamesFromText,
} from '../utils/excelSync';
import { formatInstallByEntry, parseInstallByEntry } from '../utils/staffEntryHelpers';

interface MasterListsViewProps {
  masterLists: MasterLists;
  onUpdateList: (key: MasterListKey, nextValues: string[]) => void;
  onNotifyError: (message: string) => void;
  canImportExport?: boolean;
  canExport?: boolean;
  canEdit?: boolean;
}

const LIST_DEFINITIONS: Array<{
  key: MasterListKey;
  label: string;
  description: string;
}> = [
  {
    key: 'systemTeam',
    label: 'System Team',
    description: 'Standardized POS vendor / system names used in UAT & Live forms',
  },
  {
    key: 'installBy',
    label: 'Install by',
    description:
      'Unified staff directory (Staff ID, Name, Branch Code & Branch Name) synced across all UAT & Live dropdowns',
  },
  {
    key: 'zoneLead',
    label: 'Zone Lead',
    description: 'Zone Lead names overseeing regional branches and POS deployments',
  },
  {
    key: 'posTestStatus',
    label: 'POS Test Status',
    description: 'UAT engineering lifecycle stages',
  },
  {
    key: 'integrationMethod',
    label: 'Integration Method',
    description: 'Supported communication protocols between POS software and terminal',
  },
  {
    key: 'merchantType',
    label: 'Merchant Type',
    description: 'Business categories for deployed live terminals',
  },
  {
    key: 'posType',
    label: 'POS Type',
    description: 'Approved WizarPOS hardware models',
  },
  {
    key: 'liveStatus',
    label: 'Live Status',
    description: 'Production terminal operational statuses',
  },
];

export function MasterListsView({
  masterLists,
  onUpdateList,
  onNotifyError,
  canImportExport = true,
  canExport,
  canEdit = true,
}: MasterListsViewProps) {
  const allowXlsxExport = canExport ?? canImportExport;
  const [activeKey, setActiveKey] = useState<MasterListKey>('installBy');
  const [listSearch, setListSearch] = useState('');

  // Standard single-value add/edit
  const [newItem, setNewItem] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');

  // Unified Install by (Staff ID + Name + Branch Code + Branch Name) add/edit
  const [newStaffId, setNewStaffId] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchName, setNewBranchName] = useState('');

  const [editStaffId, setEditStaffId] = useState('');
  const [editStaffName, setEditStaffName] = useState('');
  const [editBranchCode, setEditBranchCode] = useState('');
  const [editBranchName, setEditBranchName] = useState('');

  // Bulk Attach / Import state
  const [importOpen, setImportOpen] = useState(false);
  const [attachedFileName, setAttachedFileName] = useState('');
  const [bulkText, setBulkText] = useState('');
  const staffFileInputRef = useRef<HTMLInputElement>(null);

  const activeDef = LIST_DEFINITIONS.find((d) => d.key === activeKey) ?? LIST_DEFINITIONS[0];
  const currentItems = masterLists[activeKey] ?? [];
  const isInstallByTab = activeKey === 'installBy';
  const isZoneLeadTab = activeKey === 'zoneLead';
  const staffNameSuggestions = Array.from(
    new Set(
      (masterLists.installBy ?? [])
        .map((entry) => parseInstallByEntry(entry).name.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const parsedStaffCandidates = parseStaffNamesFromText(bulkText);

  const filteredItemsWithIndex = currentItems
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => {
      const q = listSearch.trim().toLowerCase();
      if (!q) return true;
      return item.toLowerCase().includes(q);
    });

  const handleStaffFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!canImportExport || !file) return;
    try {
      const names = await parseStaffListFile(file);
      if (names.length === 0) {
        onNotifyError(
          `No staff records found in "${file.name}". Ensure the file has a Name/Staff column or one entry per row.`
        );
        return;
      }
      setAttachedFileName(file.name);
      setBulkText(names.join('\n'));
      setImportOpen(true);
    } catch {
      onNotifyError('Could not read the attached file. Supported formats: .xlsx, .xls, .csv, .txt.');
    }
  };

  const applyStaffImport = (mode: 'replace' | 'merge') => {
    if (!canImportExport) return;
    if (parsedStaffCandidates.length === 0) {
      onNotifyError('Attach a staff file or paste at least one staff row first.');
      return;
    }
    if (mode === 'replace') {
      onUpdateList('installBy', parsedStaffCandidates);
    } else {
      const seenNames = new Set(
        currentItems.map((i) => parseInstallByEntry(i).name.toLowerCase())
      );
      const merged = [...currentItems];
      for (const candidate of parsedStaffCandidates) {
        const parsed = parseInstallByEntry(candidate);
        if (parsed.name && !seenNames.has(parsed.name.toLowerCase())) {
          seenNames.add(parsed.name.toLowerCase());
          merged.push(candidate);
        }
      }
      onUpdateList('installBy', merged);
    }
    setImportOpen(false);
    setAttachedFileName('');
    setBulkText('');
  };

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (isInstallByTab) {
      const staffName = newStaffName.trim();
      if (!staffName) {
        onNotifyError('Please enter a Staff Name.');
        return;
      }
      const exists = currentItems.some(
        (item) => parseInstallByEntry(item).name.toLowerCase() === staffName.toLowerCase()
      );
      if (exists) {
        onNotifyError(`"${staffName}" already exists in Install by.`);
        return;
      }
      const formatted = formatInstallByEntry({
        staffId: newStaffId,
        name: staffName,
        branchCode: newBranchCode,
        branchName: newBranchName,
      });
      onUpdateList('installBy', [...currentItems, formatted]);
      setNewStaffId('');
      setNewStaffName('');
      setNewBranchCode('');
      setNewBranchName('');
      return;
    }

    const trimmed = newItem.trim();
    if (!trimmed) {
      onNotifyError('Please enter a value before adding.');
      return;
    }
    const exists = currentItems.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) {
      onNotifyError(`"${trimmed}" already exists in ${activeDef.label}.`);
      return;
    }
    onUpdateList(activeKey, [...currentItems, trimmed]);
    setNewItem('');
  };

  const handleSaveEdit = (index: number) => {
    if (!canEdit) return;
    if (isInstallByTab) {
      const staffName = editStaffName.trim();
      if (!staffName) {
        onNotifyError('Staff Name cannot be empty.');
        return;
      }
      const duplicate = currentItems.some(
        (item, idx) =>
          idx !== index &&
          parseInstallByEntry(item).name.toLowerCase() === staffName.toLowerCase()
      );
      if (duplicate) {
        onNotifyError(`"${staffName}" already exists in Install by.`);
        return;
      }
      const next = [...currentItems];
      next[index] = formatInstallByEntry({
        staffId: editStaffId,
        name: staffName,
        branchCode: editBranchCode,
        branchName: editBranchName,
      });
      onUpdateList('installBy', next);
      setEditingIndex(null);
      setEditStaffId('');
      setEditStaffName('');
      setEditBranchCode('');
      setEditBranchName('');
      return;
    }

    const trimmed = editingValue.trim();
    if (!trimmed) {
      onNotifyError('Item value cannot be empty.');
      return;
    }
    const duplicate = currentItems.some(
      (item, idx) => idx !== index && item.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      onNotifyError(`"${trimmed}" already exists in ${activeDef.label}.`);
      return;
    }
    const next = [...currentItems];
    next[index] = trimmed;
    onUpdateList(activeKey, next);
    setEditingIndex(null);
    setEditingValue('');
  };

  const handleRemove = (index: number) => {
    if (!canEdit) return;
    if (currentItems.length <= 1) {
      onNotifyError(`${activeDef.label} must contain at least one value.`);
      return;
    }
    const next = currentItems.filter((_, i) => i !== index);
    onUpdateList(activeKey, next);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
      {/* Left List Categories (horizontal pill strip on < lg, vertical list on desktop) */}
      <div className="lg:col-span-4 glass-surface rounded-[20px] p-3 lg:p-4 h-fit">
        <div className="px-2 pb-2 text-xs font-semibold text-zinc-500 dark:text-[#82a6c4]">
          Dropdown Categories
        </div>
        <div className="flex lg:flex-col gap-1.5 overflow-x-auto cards-scroller lg:overflow-visible pb-0.5 lg:pb-0">
          {LIST_DEFINITIONS.map((def) => {
            const active = def.key === activeKey;
            return (
              <button
                key={def.key}
                type="button"
                onClick={() => {
                  setActiveKey(def.key);
                  setEditingIndex(null);
                  setListSearch('');
                  setNewItem('');
                  setNewStaffId('');
                  setNewStaffName('');
                  setNewBranchCode('');
                  setNewBranchName('');
                  if (def.key !== 'installBy') setImportOpen(false);
                }}
                className={`shrink-0 lg:w-full flex items-center justify-between gap-2 px-3.5 lg:px-4 py-2 lg:py-2.5 min-h-[38px] rounded-full text-xs lg:text-sm font-medium transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-sm'
                    : 'bg-white/70 dark:bg-[#102d48]/66 lg:bg-transparent text-zinc-700 dark:text-[#bdd5e7] hover:bg-white/80'
                }`}
              >
                <span>{def.label}</span>
                <span
                  className={`text-xs tabular-nums ${
                    active ? 'text-slate-300' : 'text-zinc-500 dark:text-[#82a6c4]'
                  }`}
                >
                  {(masterLists[def.key] ?? []).length}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Selected List Editor */}
      <div className="lg:col-span-8 glass-surface rounded-[20px] overflow-hidden">
        <div className="px-4 sm:px-6 py-4 bg-white/45 dark:bg-white/[0.05] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">{activeDef.label}</h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">{activeDef.description}</p>
          </div>

          {isInstallByTab && (
            <div className="flex flex-wrap items-center gap-2">
              {canImportExport && (
                <input
                  ref={staffFileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt,.tsv"
                  onChange={handleStaffFileChange}
                  className="hidden"
                />
              )}
              <button
                type="button"
                disabled={!canImportExport}
                onClick={() => {
                  if (!canImportExport) return;
                  staffFileInputRef.current?.click();
                }}
                title={
                  canImportExport
                    ? 'Attach Staff File (.xlsx, .xls, .csv, .txt)'
                    : 'Admin only — operators cannot import data'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 rounded-full hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/28 whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#2d5c86]/10"
              >
                <Upload className="h-3.5 w-3.5" />
                Attach Staff File
              </button>
              <button
                type="button"
                disabled={!canImportExport}
                onClick={() => {
                  if (!canImportExport) return;
                  setImportOpen((prev) => !prev);
                }}
                title={
                  canImportExport
                    ? 'Paste staff list rows to import'
                    : 'Admin only — operators cannot import data'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {canImportExport && importOpen ? 'Close Import' : 'Paste List'}
              </button>
              <button
                type="button"
                disabled={!allowXlsxExport}
                onClick={() => {
                  if (!allowXlsxExport) return;
                  exportStaffToFile(currentItems, 'xlsx');
                }}
                title={
                  allowXlsxExport
                    ? 'Export Install by directory to .xlsx'
                    : 'View-only account — cannot export data'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82"
              >
                <Download className="h-3.5 w-3.5" />
                Export .xlsx
              </button>
            </div>
          )}
        </div>

        {/* Staff & Branch Bulk Attach & Sync Panel */}
        {canImportExport && isInstallByTab && importOpen && (
          <div className="p-5 bg-white/55 dark:bg-[#102d48]/50 backdrop-blur-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
                  Attach or Paste Install by List to Sync
                </h3>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4]">
                  Upload Excel/CSV or paste rows (Staff ID, Name, Branch Code, Branch Name — or one name per line).
                </p>
              </div>
              {attachedFileName && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/85 dark:bg-[#102d48]/82 shadow-xs text-xs font-medium text-zinc-800 dark:text-[#d5e5f2]">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#2d5c86] dark:text-[#7bc0ed]" />
                  {attachedFileName}
                </span>
              )}
            </div>

            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'27082\tNEANG Chungheang\t123\tBoeng Trabaek Branch\n23283\tKHORN Lakenathavreak\t123\tBoeng Trabaek Branch'}
              className="w-full rounded-xl bg-white/85 dark:bg-[#102d48]/82 focus:bg-white dark:focus:bg-[#133250] px-3.5 py-2.5 text-sm shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
                {parsedStaffCandidates.length > 0 ? (
                  <span>
                    <strong className="text-[#111111] dark:text-[#e6f1fa]">
                      {parsedStaffCandidates.length}
                    </strong>{' '}
                    unique record{parsedStaffCandidates.length === 1 ? '' : 's'} ready to sync
                  </span>
                ) : (
                  <span>Attach a file or paste rows above to preview count</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={parsedStaffCandidates.length === 0}
                  onClick={() => applyStaffImport('merge')}
                  className="px-4 py-2 text-xs font-medium text-zinc-800 dark:text-[#d5e5f2] bg-white/85 dark:bg-[#102d48]/82 shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Merge with Current
                </button>
                <button
                  type="button"
                  disabled={parsedStaffCandidates.length === 0}
                  onClick={() => applyStaffImport('replace')}
                  className="px-4 py-2 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Sync Exact List ({parsedStaffCandidates.length})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Unified Add Form */}
        <form
          onSubmit={handleAdd}
          className="p-4 bg-white/45 dark:bg-white/[0.05] flex flex-wrap gap-2 items-end"
        >
          {isInstallByTab ? (
            <>
              <div className="w-28">
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] mb-1">
                  Staff ID
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newStaffId}
                  onChange={(e) => setNewStaffId(e.target.value)}
                  placeholder="e.g. 27082"
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:bg-slate-900/[0.025] disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors"
                />
              </div>
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] mb-1">
                  Name <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="Staff Name"
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:bg-slate-900/[0.025] disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors"
                />
              </div>
              <div className="w-28">
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] mb-1">
                  BRANCH CODE
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newBranchCode}
                  onChange={(e) => setNewBranchCode(e.target.value)}
                  placeholder="e.g. 123"
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:bg-slate-900/[0.025] disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors"
                />
              </div>
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] mb-1">
                  BRANCHES NAME
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="Branch Name"
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:bg-slate-900/[0.025] disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors"
                />
              </div>
            </>
          ) : (
            <div className="flex-1 min-w-[200px]">
              {isZoneLeadTab && (
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] mb-1">
                  Zone Lead Name <span className="text-red-600 dark:text-red-400">*</span>
                </label>
              )}
              <input
                type="text"
                disabled={!canEdit}
                list={isZoneLeadTab ? 'zone-lead-name-suggestions' : undefined}
                value={newItem}
                onChange={(e) => setNewItem(e.target.value)}
                placeholder={
                  isZoneLeadTab
                    ? 'Enter Zone Lead name (or select staff name)...'
                    : `Add new ${activeDef.label} option...`
                }
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:bg-slate-900/[0.025] disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors"
              />
              {isZoneLeadTab && (
                <datalist id="zone-lead-name-suggestions">
                  {staffNameSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              )}
            </div>
          )}
          <button
            type="submit"
            disabled={!canEdit}
            title={
              canEdit
                ? `Add ${isInstallByTab ? 'Entry' : isZoneLeadTab ? 'Name' : 'Item'}`
                : 'View-only account — cannot edit records'
            }
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100 whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add {isInstallByTab ? 'Entry' : isZoneLeadTab ? 'Name' : 'Item'}
          </button>
        </form>

        {/* Search bar for long lists */}
        {currentItems.length > 15 && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-slate-900/[0.06] dark:border-white/[0.07] bg-white/35 dark:bg-white/[0.035] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="relative flex-1 min-w-[200px] sm:max-w-sm">
              <Search className="h-3.5 w-3.5 text-zinc-400 dark:text-[#6f96b6] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder={
                  isInstallByTab
                    ? 'Filter by Staff ID, Name, BRANCH CODE, BRANCHES NAME...'
                    : `Filter ${activeDef.label}...`
                }
                className="w-full pl-8 pr-3 py-2 text-xs rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] focus:bg-white dark:focus:bg-[#133250] shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>
            <span className="text-xs text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
              {filteredItemsWithIndex.length} of {currentItems.length}
            </span>
          </div>
        )}

        {isInstallByTab ? (
          <>
            {/* Mobile Card List for Install By staff */}
            <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] bg-white/35 dark:bg-white/[0.035] max-h-[540px] overflow-y-auto">
              {filteredItemsWithIndex.map(({ item, idx }) => {
                const isEditing = editingIndex === idx;
                const parsedStaff = parseInstallByEntry(item);
                return (
                  <div key={`${activeKey}-mob-${idx}-${item}`} className="p-3.5 space-y-2">
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editStaffId}
                            onChange={(e) => setEditStaffId(e.target.value)}
                            placeholder="Staff ID"
                            className="rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                          />
                          <input
                            type="text"
                            value={editBranchCode}
                            onChange={(e) => setEditBranchCode(e.target.value)}
                            placeholder="BRANCH CODE"
                            className="rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                          />
                        </div>
                        <input
                          type="text"
                          value={editStaffName}
                          onChange={(e) => setEditStaffName(e.target.value)}
                          placeholder="Name"
                          className="w-full rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                          autoFocus
                        />
                        <input
                          type="text"
                          value={editBranchName}
                          onChange={(e) => setEditBranchName(e.target.value)}
                          placeholder="BRANCHES NAME"
                          className="w-full rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(idx)}
                            className="min-h-[36px] px-3 rounded-full bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1"
                          >
                            <Check className="h-3.5 w-3.5" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingIndex(null)}
                            className="min-h-[36px] px-3 rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-700 dark:text-[#bdd5e7] text-xs font-medium inline-flex items-center gap-1"
                          >
                            <X className="h-3.5 w-3.5" /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa]">
                            <span className="text-xs text-zinc-400 dark:text-[#6f96b6] tabular-nums mr-1.5">
                              {idx + 1}.
                            </span>
                            {parsedStaff.name}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500 dark:text-[#82a6c4] flex flex-wrap gap-x-2 gap-y-0.5">
                            {parsedStaff.staffId && (
                              <span className="font-mono text-zinc-700 dark:text-[#bdd5e7]">
                                ID: {parsedStaff.staffId}
                              </span>
                            )}
                            {(parsedStaff.branchCode || parsedStaff.branchName) && (
                              <span>
                                Branch: {parsedStaff.branchCode ? `${parsedStaff.branchCode} · ` : ''}
                                {parsedStaff.branchName}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              if (!canEdit) return;
                              setEditingIndex(idx);
                              setEditStaffId(parsedStaff.staffId);
                              setEditStaffName(parsedStaff.name);
                              setEditBranchCode(parsedStaff.branchCode);
                              setEditBranchName(parsedStaff.branchName);
                            }}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-500 dark:text-[#82a6c4] hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40"
                            aria-label={`Edit ${parsedStaff.name}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleRemove(idx)}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-500 dark:text-[#82a6c4] hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/18 disabled:opacity-40"
                            aria-label={`Remove ${parsedStaff.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-md border-b border-slate-900/[0.06] dark:border-white/[0.07] text-zinc-700 dark:text-[#bdd5e7] font-semibold z-10">
                <tr>
                  <th className="py-2.5 px-4 w-12">No.</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Staff ID</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Name</th>
                  <th className="py-2.5 px-2 w-[72px] max-w-[76px] whitespace-normal leading-tight text-center">BRANCH CODE</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">BRANCHES NAME</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                {filteredItemsWithIndex.map(({ item, idx }) => {
                  const isEditing = editingIndex === idx;
                  const parsedStaff = parseInstallByEntry(item);
                  return (
                    <tr
                      key={`${activeKey}-${idx}-${item}`}
                      className="hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                    >
                      <td className="py-2.5 px-4 tabular-nums text-zinc-400 dark:text-[#6f96b6]">{idx + 1}.</td>
                      {isEditing ? (
                        <>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={editStaffId}
                              onChange={(e) => setEditStaffId(e.target.value)}
                              placeholder="Staff ID"
                              className="w-24 rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-1 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={editStaffName}
                              onChange={(e) => setEditStaffName(e.target.value)}
                              placeholder="Name"
                              className="w-full min-w-[140px] rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                              autoFocus
                            />
                          </td>
                          <td className="py-2 px-2 text-center w-[72px] max-w-[76px]">
                            <input
                              type="text"
                              value={editBranchCode}
                              onChange={(e) => setEditBranchCode(e.target.value)}
                              placeholder="Code"
                              className="w-16 rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs font-mono text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={editBranchName}
                              onChange={(e) => setEditBranchName(e.target.value)}
                              placeholder="BRANCHES NAME"
                              className="w-full min-w-[150px] rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                            />
                          </td>
                          <td className="py-2 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(idx)}
                                className="p-1.5 rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                                aria-label="Save item"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingIndex(null)}
                                className="p-1.5 rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-200 dark:hover:bg-white/[0.14]"
                                aria-label="Cancel edit"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2.5 px-3 font-mono text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                            {parsedStaff.staffId || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-sm font-medium text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                            {parsedStaff.name}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap text-center w-[72px] max-w-[76px]">
                            {parsedStaff.branchCode || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                            {parsedStaff.branchName || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  if (!canEdit) return;
                                  setEditingIndex(idx);
                                  setEditStaffId(parsedStaff.staffId);
                                  setEditStaffName(parsedStaff.name);
                                  setEditBranchCode(parsedStaff.branchCode);
                                  setEditBranchName(parsedStaff.branchName);
                                }}
                                className="p-1.5 rounded-full text-zinc-500 dark:text-[#82a6c4] hover:text-[#111111] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                title={
                                  canEdit
                                    ? 'Edit item'
                                    : 'View-only account — cannot edit records'
                                }
                                aria-label={`Edit ${parsedStaff.name}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => handleRemove(idx)}
                                className="p-1.5 rounded-full text-zinc-500 dark:text-[#82a6c4] hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/18 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                title={
                                  canEdit
                                    ? 'Remove item'
                                    : 'View-only account — cannot edit records'
                                }
                                aria-label={`Remove ${parsedStaff.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <div className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] max-h-[600px] overflow-y-auto">
            {filteredItemsWithIndex.map(({ item, idx }) => {
              const isEditing = editingIndex === idx;
              return (
                <div
                  key={`${activeKey}-${idx}-${item}`}
                  className="px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                >
                  {isEditing ? (
                    <div className="flex-1 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editingValue}
                        onChange={(e) => setEditingValue(e.target.value)}
                        className="flex-1 rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(idx)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                        aria-label="Save item"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingIndex(null)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-200 dark:hover:bg-white/[0.14]"
                        aria-label="Cancel edit"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs tabular-nums text-zinc-400 dark:text-[#6f96b6] w-7 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                          {item}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            if (!canEdit) return;
                            setEditingIndex(idx);
                            setEditingValue(item);
                          }}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-500 dark:text-[#82a6c4] hover:text-[#111111] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                          title={
                            canEdit
                              ? 'Edit item'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Edit ${item}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleRemove(idx)}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-500 dark:text-[#82a6c4] hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/18 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                          title={
                            canEdit
                              ? 'Remove item'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Remove ${item}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
