import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRightLeft, X } from 'lucide-react';
import { LiveTerminal, MasterLists, UatTerminal } from '../types/pos';
import {
  deriveBranchesFromInstallBy,
  formatInstallByLabel,
  parseInstallByEntry,
} from '../utils/staffEntryHelpers';
import { getTodayIsoDate, normalizeLiveMonthLabel } from '../utils/uatHelpers';
import { BranchSelectFields } from './BranchSelectFields';

interface LiveTerminalModalProps {
  open: boolean;
  editingTerminal: LiveTerminal | null;
  promoteFromUat: UatTerminal | null;
  existingLiveTerminals: LiveTerminal[];
  masterLists: MasterLists;
  onClose: () => void;
  onSave: (
    data: Omit<LiveTerminal, 'id' | 'no'>,
    options: { editingId?: string; promoteUatId?: string }
  ) => void;
  onValidationError: (message: string) => void;
}

const LOCATIONS = [
  'Phnom Penh',
  'Sihanoukville',
  'Kandal',
  'Siem Reap',
  'Battambang',
  'Other Provinces',
];

export function LiveTerminalModal({
  open,
  editingTerminal,
  promoteFromUat,
  existingLiveTerminals,
  masterLists,
  onClose,
  onSave,
  onValidationError,
}: LiveTerminalModalProps) {
  const [tid, setTid] = useState('');
  const [mid, setMid] = useState('');
  const [outletName, setOutletName] = useState('');
  const [posType, setPosType] = useState('');
  const [systemCompany, setSystemCompany] = useState('');
  const [status, setStatus] = useState('LIVE');
  const [location, setLocation] = useState('Phnom Penh');
  const [address, setAddress] = useState('');
  const [serviceType, setServiceType] = useState('');
  const [merchantType, setMerchantType] = useState('');
  const [integratedDate, setIntegratedDate] = useState('');
  const [installerName, setInstallerName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [groupTelegram, setGroupTelegram] = useState('');
  const [remark, setRemark] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const installByOptions = useMemo(
    () => (masterLists.installBy ?? []).map(parseInstallByEntry).filter((e) => Boolean(e.name)),
    [masterLists.installBy]
  );

  const branchOptions = useMemo(
    () => deriveBranchesFromInstallBy(masterLists.installBy ?? [], masterLists.branches ?? []),
    [masterLists.installBy, masterLists.branches]
  );

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (promoteFromUat) {
      setTid('');
      setMid(promoteFromUat.mid);
      setOutletName(promoteFromUat.terminalName);
      setPosType(promoteFromUat.posType || masterLists.posType[0] || '');
      setSystemCompany(promoteFromUat.systemName || '');
      setStatus('LIVE');
      setLocation('Phnom Penh');
      setAddress('');
      setServiceType(promoteFromUat.integrationMethod || '');
      setMerchantType(masterLists.merchantType[0] || '');
      setIntegratedDate(getTodayIsoDate());
      setInstallerName(promoteFromUat.installBy || '');
      setBranchCode(promoteFromUat.branchCode || '');
      setBranchName(promoteFromUat.branchName || '');
      setGroupTelegram(promoteFromUat.telegramGroup || '');
      setRemark(`Promoted from UAT (${promoteFromUat.serialNumber})`);
    } else if (editingTerminal) {
      setTid(editingTerminal.tid);
      setMid(editingTerminal.mid);
      setOutletName(editingTerminal.outletName);
      setPosType(editingTerminal.posType || masterLists.posType[0] || '');
      setSystemCompany(editingTerminal.systemCompany);
      setStatus(editingTerminal.status || 'LIVE');
      setLocation(editingTerminal.location || 'Phnom Penh');
      setAddress(editingTerminal.address);
      setServiceType(editingTerminal.serviceType);
      setMerchantType(editingTerminal.merchantType || masterLists.merchantType[0] || '');
      setIntegratedDate(editingTerminal.integratedDate || getTodayIsoDate());
      setInstallerName(editingTerminal.installerName || '');
      setBranchCode(editingTerminal.branchCode || '');
      setBranchName(editingTerminal.branchName || '');
      setGroupTelegram(editingTerminal.groupTelegram);
      setRemark(editingTerminal.remark);
    } else {
      setTid('');
      setMid('');
      setOutletName('');
      setPosType(masterLists.posType[0] || 'Wizar POS Q2_USB');
      setSystemCompany('');
      setStatus(masterLists.liveStatus[0] || 'LIVE');
      setLocation('Phnom Penh');
      setAddress('');
      setServiceType(masterLists.integrationMethod[0] || '');
      setMerchantType(masterLists.merchantType[0] || '');
      setIntegratedDate(getTodayIsoDate());
      setInstallerName('');
      setBranchCode('');
      setBranchName('');
      setGroupTelegram('');
      setRemark('');
    }
  }, [open, editingTerminal, promoteFromUat, masterLists]);

  const duplicateConflict = useMemo(() => {
    const clean = tid.trim().toLowerCase();
    if (!clean) return null;
    return existingLiveTerminals.find(
      (item) =>
        item.tid.trim().toLowerCase() === clean &&
        item.id !== editingTerminal?.id
    );
  }, [tid, existingLiveTerminals, editingTerminal]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!tid.trim()) nextErrors.tid = 'TID is required';
    if (duplicateConflict) {
      nextErrors.tid = `Duplicate TID already assigned to "${duplicateConflict.outletName}"`;
    }
    if (!outletName.trim()) nextErrors.outletName = 'Outlet Name is required';
    if (!posType.trim()) nextErrors.posType = 'POS Type is required';
    if (!systemCompany.trim()) nextErrors.systemCompany = 'System Company is required';
    if (!integratedDate.trim()) nextErrors.integratedDate = 'Integrated Date is required';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      onValidationError(
        duplicateConflict
          ? `Duplicate TID detected (${tid.trim()}). Save blocked.`
          : 'Please complete all required Live Terminal fields.'
      );
      return;
    }

    onSave(
      {
        month: normalizeLiveMonthLabel(undefined, integratedDate.trim()),
        posType: posType.trim(),
        outletName: outletName.trim(),
        address: address.trim(),
        mid: mid.trim(),
        tid: tid.trim(),
        location: location.trim(),
        serviceType: serviceType.trim(),
        merchantType: merchantType.trim(),
        systemCompany: systemCompany.trim(),
        status: status.trim() || 'LIVE',
        integratedDate: integratedDate.trim(),
        installerName: installerName.trim(),
        branchCode: branchCode.trim(),
        branchName: branchName.trim(),
        groupTelegram: groupTelegram.trim(),
        remark: remark.trim(),
      },
      {
        editingId: editingTerminal?.id,
        promoteUatId: promoteFromUat?.id,
      }
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/45 dark:bg-slate-950/65 backdrop-blur-md">
      <div className="glass-surface-strong rounded-t-[24px] sm:rounded-[24px] w-full max-w-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-zinc-400/60 dark:bg-slate-400/45" aria-hidden="true" />
        </div>
        <div className="px-4 sm:px-6 py-3 sm:py-4 bg-white/50 dark:bg-[#102d48]/45 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">
              {promoteFromUat
                ? 'Promote UAT Terminal to Live'
                : editingTerminal
                  ? 'Edit Live Terminal'
                  : 'Add Live Terminal'}
            </h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
              Enforces unique TID detection and required System Company selection
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-500 dark:text-[#82a6c4] hover:text-[#111111] dark:hover:text-white hover:bg-white/70 dark:hover:bg-white/[0.09] shrink-0"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-4 overflow-y-auto flex-1"
        >
          {promoteFromUat && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 px-3.5 py-2.5 text-xs text-zinc-900 dark:text-[#e6f1fa]">
              <ArrowRightLeft className="h-4 w-4 text-[#2d5c86] dark:text-[#7bc0ed] shrink-0 mt-0.5" />
              <span>
                Promoting{' '}
                <span className="font-mono font-semibold">{promoteFromUat.serialNumber}</span>{' '}
                from UAT. Saving creates this Live record and automatically marks the UAT terminal as{' '}
                <strong>Returned</strong> with today&apos;s date.
              </span>
            </div>
          )}

          {duplicateConflict && (
            <div className="flex items-start gap-2.5 rounded-xl bg-red-50 dark:bg-red-500/16 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300">
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>
                <strong>Duplicate TID detected:</strong> TID{' '}
                <span className="font-mono font-semibold">{tid}</span> already belongs to{' '}
                <strong>{duplicateConflict.outletName}</strong> ({duplicateConflict.location}).
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                TID (Terminal ID) <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="text"
                value={tid}
                onChange={(e) => setTid(e.target.value)}
                placeholder="e.g. 88002501"
                className={`w-full rounded-xl px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 transition-colors ${
                  duplicateConflict || errors.tid
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-red-500/40'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45'
                }`}
              />
              {errors.tid && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.tid}</p>}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">MID</label>
              <input
                type="text"
                value={mid}
                onChange={(e) => setMid(e.target.value)}
                placeholder="e.g. 85500105000"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Outlet Name <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="text"
                value={outletName}
                onChange={(e) => setOutletName(e.target.value)}
                placeholder="Merchant outlet name"
                className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.outletName
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              />
              {errors.outletName && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.outletName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                System Company <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <select
                value={systemCompany}
                onChange={(e) => setSystemCompany(e.target.value)}
                className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.systemCompany
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              >
                <option value="">-- Select System Company --</option>
                {masterLists.systemTeam.map((sys) => (
                  <option key={sys} value={sys}>
                    {sys}
                  </option>
                ))}
              </select>
              {errors.systemCompany && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.systemCompany}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                POS Type <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <select
                value={posType}
                onChange={(e) => setPosType(e.target.value)}
                className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.posType
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              >
                <option value="">-- Select POS Type --</option>
                {masterLists.posType.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                {masterLists.liveStatus.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">Location</label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                {LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Integrated Date <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="date"
                value={integratedDate}
                onChange={(e) => setIntegratedDate(e.target.value)}
                className={`w-full rounded-xl px-3 py-2 text-sm tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.integratedDate
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              />
              <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
                Table Month:{' '}
                <span className="font-medium text-zinc-700 dark:text-[#bdd5e7]">
                  {normalizeLiveMonthLabel(undefined, integratedDate) || '—'}
                </span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Merchant Type
              </label>
              <select
                value={merchantType}
                onChange={(e) => setMerchantType(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                <option value="">-- Select Merchant Type --</option>
                {masterLists.merchantType.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Service Type / Method
              </label>
              <input
                type="text"
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value)}
                placeholder="e.g. ECR Cloud / IP"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Install by
              </label>
              <select
                value={installerName}
                onChange={(e) => {
                  const nextStaff = e.target.value;
                  const prevEntry = installByOptions.find(
                    (opt) => opt.name.toLowerCase() === installerName.trim().toLowerCase()
                  );
                  const nextEntry = installByOptions.find(
                    (opt) => opt.name.toLowerCase() === nextStaff.trim().toLowerCase()
                  );
                  setInstallerName(nextStaff);
                  if (nextEntry && (nextEntry.branchCode || nextEntry.branchName)) {
                    const branchUnset = !branchCode.trim() && !branchName.trim();
                    const branchFromPrevStaff =
                      Boolean(prevEntry) &&
                      branchCode.trim() === prevEntry!.branchCode &&
                      branchName.trim() === prevEntry!.branchName;
                    if (branchUnset || branchFromPrevStaff) {
                      setBranchCode(nextEntry.branchCode);
                      setBranchName(nextEntry.branchName);
                    }
                  }
                }}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                <option value="">-- Select Install by --</option>
                {installerName &&
                  !installByOptions.some(
                    (opt) => opt.name.toLowerCase() === installerName.trim().toLowerCase()
                  ) && <option value={installerName}>{installerName}</option>}
                {installByOptions.map((opt) => (
                  <option key={opt.raw || opt.name} value={opt.name}>
                    {formatInstallByLabel(opt)}
                  </option>
                ))}
              </select>
              {(() => {
                const selectedOpt = installerName
                  ? installByOptions.find(
                      (opt) => opt.name.toLowerCase() === installerName.trim().toLowerCase()
                    )
                  : undefined;
                if (!selectedOpt) return null;
                return (
                  <p className="mt-1 text-[11px] text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
                    Staff ID: <strong className="text-zinc-800 dark:text-[#d5e5f2]">{selectedOpt.staffId || '—'}</strong>{' '}
                    · Name: <strong className="text-zinc-800 dark:text-[#d5e5f2]">{selectedOpt.name}</strong> · BRANCH
                    CODE: <strong className="text-zinc-800 dark:text-[#d5e5f2]">{branchCode || selectedOpt.branchCode || '—'}</strong>{' '}
                    · BRANCHES NAME:{' '}
                    <strong className="text-zinc-800 dark:text-[#d5e5f2]">{branchName || selectedOpt.branchName || '—'}</strong>
                  </p>
                );
              })()}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Group Telegram
              </label>
              <input
                type="text"
                value={groupTelegram}
                onChange={(e) => setGroupTelegram(e.target.value)}
                placeholder="e.g. Live-Odoo"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <BranchSelectFields
              branches={branchOptions}
              branchCode={branchCode}
              branchName={branchName}
              onChange={(nextCode, nextName) => {
                setBranchCode(nextCode);
                setBranchName(nextName);
              }}
            />

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, Sangkat, Khan"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">Remark</label>
              <input
                type="text"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Deployment note"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 text-sm font-medium text-zinc-700 dark:text-[#bdd5e7] bg-slate-900/[0.05] dark:bg-white/[0.065] rounded-full hover:bg-slate-900/[0.09] dark:hover:bg-white/[0.12] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(duplicateConflict)}
              className="min-h-[40px] px-5 py-2 text-sm font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {promoteFromUat
                ? 'Promote & Mark UAT Returned'
                : editingTerminal
                  ? 'Save Changes'
                  : 'Add Live Terminal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
