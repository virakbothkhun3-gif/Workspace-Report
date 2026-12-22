import { FormEvent, useEffect, useMemo, useState } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { MasterLists, UatTerminal } from '../types/pos';
import {
  deriveBranchesFromInstallBy,
  formatInstallByLabel,
  parseInstallByEntry,
} from '../utils/staffEntryHelpers';
import { getTodayIsoDate } from '../utils/uatHelpers';
import { BranchSelectFields } from './BranchSelectFields';

interface UatTerminalModalProps {
  open: boolean;
  editingTerminal: UatTerminal | null;
  masterLists: MasterLists;
  onClose: () => void;
  onSave: (data: Omit<UatTerminal, 'id' | 'no'>, editingId?: string) => void;
  onValidationError: (message: string) => void;
}

export function UatTerminalModal({
  open,
  editingTerminal,
  masterLists,
  onClose,
  onSave,
  onValidationError,
}: UatTerminalModalProps) {
  const [serialNumber, setSerialNumber] = useState('');
  const [mid, setMid] = useState('');
  const [terminalType, setTerminalType] = useState('WizarPOS Q2');
  const [terminalName, setTerminalName] = useState('');
  const [systemName, setSystemName] = useState('');
  const [posTestStatus, setPosTestStatus] = useState('Pending Integration');
  const [posType, setPosType] = useState('');
  const [testingReason, setTestingReason] = useState('');
  const [integrationMethod, setIntegrationMethod] = useState('');
  const [installDate, setInstallDate] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [installBy, setInstallBy] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [telegramGroup, setTelegramGroup] = useState('');
  const [remarks, setRemarks] = useState('');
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
    if (editingTerminal) {
      setSerialNumber(editingTerminal.serialNumber);
      setMid(editingTerminal.mid);
      setTerminalType(editingTerminal.terminalType || 'WizarPOS Q2');
      setTerminalName(editingTerminal.terminalName);
      setSystemName(editingTerminal.systemName);
      setPosTestStatus(editingTerminal.posTestStatus || masterLists.posTestStatus[0] || '');
      setPosType(editingTerminal.posType || masterLists.posType[0] || '');
      setTestingReason(editingTerminal.testingReason);
      setIntegrationMethod(
        editingTerminal.integrationMethod || masterLists.integrationMethod[0] || ''
      );
      setInstallDate(editingTerminal.installDate);
      setReturnDate(editingTerminal.returnDate);
      setInstallBy(editingTerminal.installBy);
      setBranchCode(editingTerminal.branchCode || '');
      setBranchName(editingTerminal.branchName || '');
      setTelegramGroup(editingTerminal.telegramGroup);
      setRemarks(editingTerminal.remarks);
    } else {
      setSerialNumber('');
      setMid('');
      setTerminalType('WizarPOS Q2');
      setTerminalName('');
      setSystemName(masterLists.systemTeam[0] || '');
      setPosTestStatus(masterLists.posTestStatus[0] || 'Pending Integration');
      setPosType(masterLists.posType[0] || 'Wizar POS Q2_USB');
      setTestingReason('');
      setIntegrationMethod(masterLists.integrationMethod[0] || '');
      setInstallDate(getTodayIsoDate());
      setReturnDate('');
      setInstallBy('');
      setBranchCode('');
      setBranchName('');
      setTelegramGroup('');
      setRemarks('');
    }
  }, [open, editingTerminal, masterLists]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!serialNumber.trim()) nextErrors.serialNumber = 'Serial Number is required';
    if (!terminalType.trim()) nextErrors.terminalType = 'Terminal Type is required';
    if (!terminalName.trim()) nextErrors.terminalName = 'Terminal Name is required';
    if (!installDate.trim()) nextErrors.installDate = 'Install Date is required';
    if (!installBy.trim()) nextErrors.installBy = 'Install By is required';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      onValidationError('Please complete all required UAT fields before saving.');
      return;
    }

    onSave(
      {
        serialNumber: serialNumber.trim(),
        mid: mid.trim(),
        terminalType: terminalType.trim(),
        terminalName: terminalName.trim(),
        systemName: systemName.trim(),
        posTestStatus: posTestStatus.trim(),
        posType: posType.trim(),
        testingReason: testingReason.trim(),
        integrationMethod: integrationMethod.trim(),
        installDate: installDate.trim(),
        returnDate: returnDate.trim(),
        installBy: installBy.trim(),
        branchCode: branchCode.trim(),
        branchName: branchName.trim(),
        telegramGroup: telegramGroup.trim(),
        remarks: remarks.trim(),
      },
      editingTerminal?.id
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
              {editingTerminal ? 'Edit UAT Terminal' : 'Issue UAT Terminal'}
            </h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
              Required fields enforce Install Date and Install By standardization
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
          {Object.keys(errors).length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl bg-red-50 dark:bg-red-500/16 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300">
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>Please fill in the highlighted required fields.</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Serial Number <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="e.g. WPQ2-00105999"
                className={`w-full rounded-xl px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.serialNumber
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              />
              {errors.serialNumber && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.serialNumber}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">MID</label>
              <input
                type="text"
                value={mid}
                onChange={(e) => setMid(e.target.value)}
                placeholder="e.g. 855620001999"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Terminal Type <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="text"
                value={terminalType}
                onChange={(e) => setTerminalType(e.target.value)}
                placeholder="e.g. WizarPOS Q2"
                className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.terminalType
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Terminal Name <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="text"
                value={terminalName}
                onChange={(e) => setTerminalName(e.target.value)}
                placeholder="Merchant / Outlet name"
                className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.terminalName
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                System Name
              </label>
              <select
                value={systemName}
                onChange={(e) => setSystemName(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                <option value="">-- Select System --</option>
                {masterLists.systemTeam.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                POS Type
              </label>
              <select
                value={posType}
                onChange={(e) => setPosType(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                <option value="">-- Select POS Type --</option>
                {masterLists.posType.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                POS Test Status
              </label>
              <select
                value={posTestStatus}
                onChange={(e) => setPosTestStatus(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                {masterLists.posTestStatus.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Integration Method
              </label>
              <select
                value={integrationMethod}
                onChange={(e) => setIntegrationMethod(e.target.value)}
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                <option value="">-- Select Method --</option>
                {masterLists.integrationMethod.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Install Date <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                type="date"
                value={installDate}
                onChange={(e) => setInstallDate(e.target.value)}
                className={`w-full rounded-xl px-3 py-2 text-sm tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.installDate
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              />
              {errors.installDate && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.installDate}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Install by <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <select
                value={installBy}
                onChange={(e) => {
                  const nextStaff = e.target.value;
                  const prevEntry = installByOptions.find(
                    (opt) => opt.name.toLowerCase() === installBy.trim().toLowerCase()
                  );
                  const nextEntry = installByOptions.find(
                    (opt) => opt.name.toLowerCase() === nextStaff.trim().toLowerCase()
                  );
                  setInstallBy(nextStaff);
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
                className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                  errors.installBy
                    ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
                }`}
              >
                <option value="">-- Select Install by --</option>
                {installBy &&
                  !installByOptions.some(
                    (opt) => opt.name.toLowerCase() === installBy.trim().toLowerCase()
                  ) && <option value={installBy}>{installBy}</option>}
                {installByOptions.map((opt) => (
                  <option key={opt.raw || opt.name} value={opt.name}>
                    {formatInstallByLabel(opt)}
                  </option>
                ))}
              </select>
              {errors.installBy && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.installBy}</p>
              )}
              {(() => {
                const selectedOpt = installBy
                  ? installByOptions.find(
                      (opt) => opt.name.toLowerCase() === installBy.trim().toLowerCase()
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

            <BranchSelectFields
              branches={branchOptions}
              branchCode={branchCode}
              branchName={branchName}
              onChange={(nextCode, nextName) => {
                setBranchCode(nextCode);
                setBranchName(nextName);
              }}
            />

            {editingTerminal && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                  Return Date
                </label>
                <input
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Telegram Group / Channel
              </label>
              <input
                type="text"
                value={telegramGroup}
                onChange={(e) => setTelegramGroup(e.target.value)}
                placeholder="e.g. POS-UAT-Odoo"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Testing Reason
              </label>
              <input
                type="text"
                value={testingReason}
                onChange={(e) => setTestingReason(e.target.value)}
                placeholder="e.g. Dynamic QR Payload Check"
                className="w-full rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                Remarks
              </label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Notes or handover instructions..."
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
              className="min-h-[40px] px-5 py-2 text-sm font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm transition-colors"
            >
              {editingTerminal ? 'Save Changes' : 'Issue UAT Terminal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
