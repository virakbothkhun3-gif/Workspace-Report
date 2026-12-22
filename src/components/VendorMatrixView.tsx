import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Search, X } from 'lucide-react';
import { LiveTerminal, MasterLists, UatTerminal, VendorInfo } from '../types/pos';

interface VendorMatrixViewProps {
  vendors: VendorInfo[];
  liveTerminals: LiveTerminal[];
  uatTerminals: UatTerminal[];
  masterLists: MasterLists;
  onUpdateVendor: (vendor: VendorInfo) => void;
  onAddVendor: (vendor: Omit<VendorInfo, 'id'>) => void;
  onViewTerminals: (vendorName: string, target: 'live' | 'uat') => void;
  canEdit?: boolean;
}

type VendorFilter = 'All' | 'Ready' | 'In Progress' | 'Missing Contact';

function SupportTag({ value }: { value: string }) {
  const isWorking = value.toLowerCase() === 'working';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${
        isWorking ? 'bg-emerald-50 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300' : 'bg-red-50 dark:bg-red-500/16 text-red-700 dark:text-red-300'
      }`}
    >
      {value || 'Not working'}
    </span>
  );
}

function ReadinessTag({ value }: { value: string }) {
  const isReady = value.toLowerCase() === 'ready';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${
        isReady ? 'bg-emerald-50 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-500/16 text-amber-800 dark:text-amber-300'
      }`}
    >
      {value || 'In Progress'}
    </span>
  );
}

export function VendorMatrixView({
  vendors,
  liveTerminals,
  uatTerminals,
  masterLists,
  onUpdateVendor,
  onAddVendor,
  onViewTerminals,
  canEdit = true,
}: VendorMatrixViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<VendorFilter>('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<VendorInfo | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [newVendor, setNewVendor] = useState<Omit<VendorInfo, 'id'>>({
    vendorName: '',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: '',
    contactNumber: '',
    terminalSupport: 'Q2_USB, Q2 Pro',
    integrationMethod: masterLists.integrationMethod[0] || 'REST API v2',
    remark: '',
  });

  const terminalCountsByVendor = useMemo(() => {
    const liveMap = new Map<string, number>();
    const uatMap = new Map<string, number>();
    for (const l of liveTerminals) {
      if (l.systemCompany) {
        const key = l.systemCompany.toLowerCase();
        liveMap.set(key, (liveMap.get(key) || 0) + 1);
      }
    }
    for (const u of uatTerminals) {
      if (u.systemName) {
        const key = u.systemName.toLowerCase();
        uatMap.set(key, (uatMap.get(key) || 0) + 1);
      }
    }
    return { liveMap, uatMap };
  }, [liveTerminals, uatTerminals]);

  const counts = useMemo(() => {
    const ready = vendors.filter((v) => v.readinessStatus === 'Ready').length;
    const inProgress = vendors.filter((v) => v.readinessStatus !== 'Ready').length;
    const missingContact = vendors.filter(
      (v) => !v.contactPerson?.trim() || !v.contactNumber?.trim()
    ).length;
    return { all: vendors.length, ready, inProgress, missingContact };
  }, [vendors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors.filter((v) => {
      if (filter === 'Ready' && v.readinessStatus !== 'Ready') return false;
      if (filter === 'In Progress' && v.readinessStatus === 'Ready') return false;
      if (
        filter === 'Missing Contact' &&
        v.contactPerson?.trim() &&
        v.contactNumber?.trim()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        v.vendorName.toLowerCase().includes(q) ||
        v.contactPerson.toLowerCase().includes(q) ||
        v.integrationMethod.toLowerCase().includes(q) ||
        (v.remark ?? '').toLowerCase().includes(q)
      );
    });
  }, [vendors, filter, search]);

  const startEdit = (v: VendorInfo) => {
    if (!canEdit) return;
    setEditingId(v.id);
    setDraft({ ...v, remark: v.remark ?? '' });
  };

  const saveEdit = () => {
    if (!canEdit || !draft || !draft.vendorName.trim()) return;
    onUpdateVendor({
      ...draft,
      vendorName: draft.vendorName.trim(),
      contactPerson: draft.contactPerson.trim(),
      contactNumber: draft.contactNumber.trim(),
      terminalSupport: draft.terminalSupport.trim(),
      remark: (draft.remark ?? '').trim(),
    });
    setEditingId(null);
    setDraft(null);
  };

  const handleCreateVendor = () => {
    if (!canEdit || !newVendor.vendorName.trim()) return;
    onAddVendor({
      ...newVendor,
      vendorName: newVendor.vendorName.trim(),
      contactPerson: newVendor.contactPerson.trim(),
      contactNumber: newVendor.contactNumber.trim(),
      remark: (newVendor.remark ?? '').trim(),
    });
    setAddingNew(false);
    setNewVendor({
      vendorName: '',
      qd6Support: 'Working',
      q2ProSupport: 'Working',
      readinessStatus: 'Ready',
      contactPerson: '',
      contactNumber: '',
      terminalSupport: 'Q2_USB, Q2 Pro',
      integrationMethod: masterLists.integrationMethod[0] || 'REST API v2',
      remark: '',
    });
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="glass-surface rounded-[20px] p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="h-4 w-4 text-zinc-400 dark:text-[#6f96b6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor name, contact person, integration method, or remark..."
              className="w-full min-h-[40px] rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] focus:bg-white dark:focus:bg-[#133250] backdrop-blur-sm shadow-xs pl-10 pr-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
          </div>

          <button
            type="button"
            disabled={!canEdit}
            onClick={() => {
              if (!canEdit) return;
              setAddingNew((prev) => !prev);
            }}
            title={
              canEdit
                ? 'Add new POS vendor'
                : 'View-only account — cannot edit records'
            }
            className="min-h-[38px] self-end sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100 whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Vendor
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-900/[0.06] dark:bg-white/[0.08] backdrop-blur-sm rounded-full max-w-full overflow-x-auto cards-scroller">
            {(
              [
                { id: 'All', count: counts.all },
                { id: 'Ready', count: counts.ready },
                { id: 'In Progress', count: counts.inProgress },
                { id: 'Missing Contact', count: counts.missingContact },
              ] as Array<{ id: VendorFilter; count: number }>
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-sm'
                      : 'text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  {tab.id}{' '}
                  <span
                    className={`tabular-nums ml-1 ${
                      active ? 'text-slate-300' : 'text-zinc-500 dark:text-[#82a6c4]'
                    }`}
                  >
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>

          <span className="text-xs text-[#52525b] dark:text-[#9cbcd4]">
            Tap Edit on any vendor to update contact details
          </span>
        </div>

        {canEdit && addingNew && (
          <div className="pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              placeholder="Vendor / System Name *"
              value={newVendor.vendorName}
              onChange={(e) => setNewVendor({ ...newVendor, vendorName: e.target.value })}
              className="rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
            <input
              type="text"
              placeholder="Contact Person"
              value={newVendor.contactPerson}
              onChange={(e) => setNewVendor({ ...newVendor, contactPerson: e.target.value })}
              className="rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
            <input
              type="text"
              placeholder="Contact Number"
              value={newVendor.contactNumber}
              onChange={(e) => setNewVendor({ ...newVendor, contactNumber: e.target.value })}
              className="rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
            <div className="flex items-center gap-2">
              <select
                value={newVendor.readinessStatus}
                onChange={(e) =>
                  setNewVendor({ ...newVendor, readinessStatus: e.target.value })
                }
                className="flex-1 rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              >
                <option value="Ready">Ready</option>
                <option value="In Progress">In Progress</option>
              </select>
              <button
                type="button"
                onClick={handleCreateVendor}
                className="px-3.5 py-2 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setAddingNew(false)}
                className="px-3 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.09] dark:hover:bg-white/[0.12] rounded-full transition-colors"
              >
                Cancel
              </button>
            </div>
            <input
              type="text"
              placeholder="Remark (optional)"
              value={newVendor.remark ?? ''}
              onChange={(e) => setNewVendor({ ...newVendor, remark: e.target.value })}
              className="sm:col-span-2 lg:col-span-4 rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
          </div>
        )}
      </div>

      {/* Vendor Matrix Cards (Mobile) & Table (Desktop) */}
      <div className="glass-surface rounded-[20px] overflow-hidden">
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
          {filtered.map((vendor, index) => {
            const isEditing = editingId === vendor.id && draft !== null;
            const missingContact =
              !vendor.contactPerson?.trim() || !vendor.contactNumber?.trim();
            const liveCount =
              terminalCountsByVendor.liveMap.get(vendor.vendorName.toLowerCase()) || 0;
            const uatCount =
              terminalCountsByVendor.uatMap.get(vendor.vendorName.toLowerCase()) || 0;

            return (
              <div
                key={`card-${vendor.id}`}
                className={`p-4 space-y-2.5 ${
                  missingContact && !isEditing ? 'bg-amber-50/70 dark:bg-amber-500/12' : 'bg-white/35 dark:bg-white/[0.035]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-mono text-zinc-400 dark:text-[#6f96b6]">#{index + 1}</span>
                    <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">{vendor.vendorName}</h3>
                  </div>
                  <ReadinessTag value={vendor.readinessStatus} />
                </div>

                {isEditing && draft ? (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-[#82a6c4] mb-1">QD6 Support</label>
                        <select
                          value={draft.qd6Support}
                          onChange={(e) => setDraft({ ...draft, qd6Support: e.target.value })}
                          className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          <option value="Working">Working</option>
                          <option value="Not working">Not working</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-[#82a6c4] mb-1">Q2Pro Support</label>
                        <select
                          value={draft.q2ProSupport}
                          onChange={(e) => setDraft({ ...draft, q2ProSupport: e.target.value })}
                          className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          <option value="Working">Working</option>
                          <option value="Not working">Not working</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-[#82a6c4] mb-1">Readiness</label>
                        <select
                          value={draft.readinessStatus}
                          onChange={(e) => setDraft({ ...draft, readinessStatus: e.target.value })}
                          className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          <option value="Ready">Ready</option>
                          <option value="In Progress">In Progress</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-[#82a6c4] mb-1">Method</label>
                        <select
                          value={draft.integrationMethod}
                          onChange={(e) => setDraft({ ...draft, integrationMethod: e.target.value })}
                          className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-2.5 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          {masterLists.integrationMethod.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={draft.contactPerson}
                      onChange={(e) => setDraft({ ...draft, contactPerson: e.target.value })}
                      placeholder="Contact Person"
                      className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                    />
                    <input
                      type="text"
                      value={draft.contactNumber}
                      onChange={(e) => setDraft({ ...draft, contactNumber: e.target.value })}
                      placeholder="Contact Number (+855 ...)"
                      className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                    />
                    <input
                      type="text"
                      value={draft.terminalSupport}
                      onChange={(e) => setDraft({ ...draft, terminalSupport: e.target.value })}
                      placeholder="Terminal Support"
                      className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                    />
                    <input
                      type="text"
                      value={draft.remark ?? ''}
                      onChange={(e) => setDraft({ ...draft, remark: e.target.value })}
                      placeholder="Remark (optional)"
                      className="w-full rounded-lg bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] px-3 py-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setDraft(null);
                        }}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-700 dark:text-[#bdd5e7] text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={saveEdit}
                        className="min-h-[36px] px-4 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-medium"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[11px] text-zinc-500 dark:text-[#82a6c4]">QD6:</span>
                      <SupportTag value={vendor.qd6Support} />
                      <span className="text-[11px] text-zinc-500 dark:text-[#82a6c4]">Q2Pro:</span>
                      <SupportTag value={vendor.q2ProSupport} />
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                      <div className="min-w-0">
                        <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Contact Person</span>
                        <span className="text-zinc-800 dark:text-[#d5e5f2] truncate block">
                          {vendor.contactPerson || 'Missing contact'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Phone</span>
                        <span className="font-mono text-zinc-700 dark:text-[#bdd5e7] truncate block">
                          {vendor.contactNumber || 'Missing number'}
                        </span>
                      </div>
                      <div className="col-span-2 text-[11px] text-zinc-500 dark:text-[#82a6c4] truncate">
                        {vendor.terminalSupport} · {vendor.integrationMethod}
                      </div>
                      {vendor.remark && (
                        <div className="col-span-2 min-w-0">
                          <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Remark</span>
                          <span className="text-zinc-600 dark:text-[#9cbcd4] whitespace-normal break-words leading-snug block">
                            {vendor.remark}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="pt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewTerminals(vendor.vendorName, 'live')}
                          className="min-h-[34px] px-3 py-1 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 tabular-nums"
                        >
                          Live ({liveCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewTerminals(vendor.vendorName, 'uat')}
                          className="min-h-[34px] px-3 py-1 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] tabular-nums"
                        >
                          UAT ({uatCount})
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => startEdit(vendor)}
                        className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="py-12 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
              No vendors match the current search or filter.
            </div>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-white/75 dark:bg-[#102d48]/72 backdrop-blur-md border-b border-slate-900/[0.06] dark:border-white/[0.07] text-zinc-700 dark:text-[#bdd5e7] font-semibold">
                <th className="py-3 px-3 whitespace-nowrap">#</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[170px]">
                  Vendor / System Name
                </th>
                <th className="py-3 px-3 whitespace-nowrap">QD6 Support</th>
                <th className="py-3 px-3 whitespace-nowrap">Q2Pro Support</th>
                <th className="py-3 px-3 whitespace-nowrap">Readiness Status</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[150px]">Contact Person</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[140px]">Contact Number</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[160px]">Terminal Support</th>
                <th className="py-3 px-3 whitespace-nowrap">Integration Method</th>
                <th className="py-3 px-3 whitespace-nowrap min-w-[160px]">Remark</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">View Terminals</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {filtered.map((vendor, index) => {
                const isEditing = editingId === vendor.id && draft !== null;
                const missingContact =
                  !vendor.contactPerson?.trim() || !vendor.contactNumber?.trim();
                const liveCount =
                  terminalCountsByVendor.liveMap.get(vendor.vendorName.toLowerCase()) || 0;
                const uatCount =
                  terminalCountsByVendor.uatMap.get(vendor.vendorName.toLowerCase()) || 0;

                return (
                  <tr
                    key={vendor.id}
                    className={`transition-colors ${
                      missingContact && !isEditing
                        ? 'bg-amber-50/70 dark:bg-amber-500/12 hover:bg-amber-50/90 dark:hover:bg-amber-500/20'
                        : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <td className="py-2.5 px-3 tabular-nums text-zinc-500 dark:text-[#82a6c4]">{index + 1}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                      {vendor.vendorName}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draft.qd6Support}
                          onChange={(e) =>
                            setDraft({ ...draft, qd6Support: e.target.value })
                          }
                          className="rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          <option value="Working">Working</option>
                          <option value="Not working">Not working</option>
                        </select>
                      ) : (
                        <SupportTag value={vendor.qd6Support} />
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draft.q2ProSupport}
                          onChange={(e) =>
                            setDraft({ ...draft, q2ProSupport: e.target.value })
                          }
                          className="rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          <option value="Working">Working</option>
                          <option value="Not working">Not working</option>
                        </select>
                      ) : (
                        <SupportTag value={vendor.q2ProSupport} />
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draft.readinessStatus}
                          onChange={(e) =>
                            setDraft({ ...draft, readinessStatus: e.target.value })
                          }
                          className="rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          <option value="Ready">Ready</option>
                          <option value="In Progress">In Progress</option>
                        </select>
                      ) : (
                        <ReadinessTag value={vendor.readinessStatus} />
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draft.contactPerson}
                          onChange={(e) =>
                            setDraft({ ...draft, contactPerson: e.target.value })
                          }
                          placeholder="Contact Person"
                          className="w-full rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        />
                      ) : vendor.contactPerson ? (
                        <span className="text-zinc-800 dark:text-[#d5e5f2]">{vendor.contactPerson}</span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => startEdit(vendor)}
                          title={
                            canEdit
                              ? 'Add contact person'
                              : 'View-only account — cannot edit records'
                          }
                          className="text-amber-700 dark:text-amber-300 font-medium hover:underline disabled:text-zinc-400 disabled:no-underline disabled:cursor-not-allowed"
                        >
                          + Add contact
                        </button>
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draft.contactNumber}
                          onChange={(e) =>
                            setDraft({ ...draft, contactNumber: e.target.value })
                          }
                          placeholder="+855 ..."
                          className="w-full rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        />
                      ) : vendor.contactNumber ? (
                        <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
                          {vendor.contactNumber}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => startEdit(vendor)}
                          title={
                            canEdit
                              ? 'Add contact number'
                              : 'View-only account — cannot edit records'
                          }
                          className="text-amber-700 dark:text-amber-300 font-medium hover:underline disabled:text-zinc-400 disabled:no-underline disabled:cursor-not-allowed"
                        >
                          + Add number
                        </button>
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draft.terminalSupport}
                          onChange={(e) =>
                            setDraft({ ...draft, terminalSupport: e.target.value })
                          }
                          className="w-full rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        />
                      ) : (
                        <span className="text-zinc-700 dark:text-[#bdd5e7]">{vendor.terminalSupport}</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draft.integrationMethod}
                          onChange={(e) =>
                            setDraft({ ...draft, integrationMethod: e.target.value })
                          }
                          className="rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        >
                          {masterLists.integrationMethod.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-zinc-700 dark:text-[#bdd5e7]">{vendor.integrationMethod}</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 min-w-[160px] max-w-[240px]">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draft.remark ?? ''}
                          onChange={(e) =>
                            setDraft({ ...draft, remark: e.target.value })
                          }
                          placeholder="Remark..."
                          className="w-full rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] focus:bg-white dark:focus:bg-[#133250] px-2 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                        />
                      ) : (
                        <span
                          className="block truncate text-zinc-600 dark:text-[#9cbcd4]"
                          title={vendor.remark}
                        >
                          {vendor.remark || '—'}
                        </span>
                      )}
                    </td>

                    <td className="py-2 px-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewTerminals(vendor.vendorName, 'live')}
                          className="px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/28 tabular-nums transition-colors"
                        >
                          Live ({liveCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewTerminals(vendor.vendorName, 'uat')}
                          className="px-2.5 py-1 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] tabular-nums transition-colors"
                        >
                          UAT ({uatCount})
                        </button>
                      </div>
                    </td>

                    <td className="py-2 px-3 whitespace-nowrap text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={saveEdit}
                            className="p-1.5 rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                            title="Save vendor changes"
                            aria-label="Save vendor"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setDraft(null);
                            }}
                            className="p-1.5 rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-200 dark:hover:bg-white/[0.14]"
                            title="Cancel editing"
                            aria-label="Cancel edit"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => startEdit(vendor)}
                          className="p-1.5 rounded-full text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                          title={
                            canEdit
                              ? 'Inline edit vendor'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Edit ${vendor.vendorName}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                    No vendors match the current search or filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
