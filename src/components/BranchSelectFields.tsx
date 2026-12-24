import { useEffect, useMemo, useState } from 'react';
import { findBranchByCode, parseBranchEntry } from '../utils/branchHelpers';

interface BranchSelectFieldsProps {
  branches: string[];
  branchCode: string;
  branchName: string;
  onChange: (nextCode: string, nextName: string) => void;
}

export function BranchSelectFields({
  branches,
  branchCode,
  branchName,
  onChange,
}: BranchSelectFieldsProps) {
  const parsedBranches = useMemo(
    () => branches.map(parseBranchEntry).filter((b) => b.code || b.name),
    [branches]
  );

  const matched = useMemo(() => {
    const codeKey = branchCode.trim().toLowerCase();
    const nameKey = branchName.trim().toLowerCase();
    if (!codeKey) return undefined;
    if (nameKey) {
      const exactBoth = parsedBranches.find(
        (b) => b.code.toLowerCase() === codeKey && b.name.toLowerCase() === nameKey
      );
      if (exactBoth) return exactBoth;
    }
    return parsedBranches.find((b) => b.code.toLowerCase() === codeKey);
  }, [parsedBranches, branchCode, branchName]);

  const [manualMode, setManualMode] = useState(false);

  useEffect(() => {
    if ((branchCode.trim() || branchName.trim()) && !matched) {
      setManualMode(true);
    } else if (!branchCode.trim() && !branchName.trim()) {
      setManualMode(false);
    }
  }, [branchCode, branchName, matched]);

  return (
    <>
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5]">BRANCH CODE</label>
          {manualMode && parsedBranches.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setManualMode(false);
                if (!matched) {
                  onChange('', '');
                }
              }}
              className="text-[11px] font-medium text-[#005D7B] hover:text-[#111111] dark:text-[#68C1D5] dark:hover:text-white"
            >
              Use Master List
            </button>
          )}
        </div>

        {manualMode ? (
          <input
            type="text"
            value={branchCode}
            onChange={(e) => {
              const nextCode = e.target.value;
              const autoMatch = findBranchByCode(branches, nextCode);
              onChange(nextCode, autoMatch ? autoMatch.name : branchName);
            }}
            placeholder="e.g. 100"
            className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] dark:text-[#e6f1fa] dark:placeholder:text-[#89b1c9] px-3 py-2 text-sm font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
          />
        ) : (
          <select
            value={matched ? matched.raw : ''}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__CUSTOM__') {
                setManualMode(true);
                onChange('', '');
                return;
              }
              if (!val) {
                onChange('', '');
                return;
              }
              const found = parsedBranches.find((b) => b.raw === val);
              onChange(found ? found.code : val, found ? found.name : '');
            }}
            className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
          >
            <option value="">-- Select Branch Code --</option>
            {parsedBranches.map((b) => (
              <option key={b.raw} value={b.raw}>
                {b.code} — {b.name}
              </option>
            ))}
            <option value="__CUSTOM__">Other / Enter manually...</option>
          </select>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
          BRANCHES NAME{' '}
          {matched && !manualMode && (
            <span className="text-[11px] font-normal text-emerald-700 dark:text-emerald-400">(Auto-filled)</span>
          )}
        </label>
        <input
          type="text"
          value={branchName}
          readOnly={!manualMode && Boolean(matched)}
          onChange={(e) => onChange(branchCode, e.target.value)}
          placeholder={manualMode ? 'Enter branch name' : 'Auto-filled from Branch Code'}
          className={`w-full rounded-xl px-3 py-2 text-sm dark:text-[#e6f1fa] dark:placeholder:text-[#89b1c9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors ${
            !manualMode && matched
              ? 'bg-slate-900/[0.03] text-zinc-700 dark:bg-white/[0.04] dark:text-[#b7d1e5]'
              : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] focus:bg-white dark:focus:bg-[#133250]'
          }`}
        />
      </div>
    </>
  );
}
