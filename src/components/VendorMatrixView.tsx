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
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border whitespace-nowrap ${
        isWorking
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-red-50 text-red-700 border-red-200'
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
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border whitespace-nowrap ${
        isReady
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-amber-50 text-amber-800 border-amber-200'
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
        v.integrationMethod.toLowerCase().includes(q)
      );
    });
  }, [vendors, filter, search]);

  const startEdit = (v: VendorInfo) => {
    if (!canEdit) return;
    setEditingId(v.id);
    setDraft({ ...v });
  };

  const saveEdit = () => {
    if (!canEdit || !draft || !draft.vendorName.trim()) return;
    onUpdateVendor({
      ...draft,
      vendorName: draft.vendorName.trim(),
      contactPerson: draft.contactPerson.trim(),
      contactNumber: draft.contactNumber.trim(),
      terminalSupport: draft.terminalSupport.trim(),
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
    });
  };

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
              placeholder="Search vendor name, contact person, or integration method..."
              className="w-full rounded-full border border-zinc-300 pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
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
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#111111] rounded-full hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#111111] whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Vendor
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 rounded-full">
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
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#111111] text-white shadow-sm'
                      : 'text-zinc-600 hover:text-[#111111]'
                  }`}
                >
                  {tab.id}{' '}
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

          <span className="text-xs text-[#52525b]">
            Click Edit on any row to update missing vendor contacts inline
          </span>
        </div>

        {canEdit && addingNew && (
          <div className="pt-3 border-t border-zinc-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              placeholder="Vendor / System Name *"
              value={newVendor.vendorName}
              onChange={(e) => setNewVendor({ ...newVendor, vendorName: e.target.value })}
              className="rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
            <input
              type="text"
              placeholder="Contact Person"
              value={newVendor.contactPerson}
              onChange={(e) => setNewVendor({ ...newVendor, contactPerson: e.target.value })}
              className="rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
            <input
              type="text"
              placeholder="Contact Number"
              value={newVendor.contactNumber}
              onChange={(e) => setNewVendor({ ...newVendor, contactNumber: e.target.value })}
              className="rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
            <div className="flex items-center gap-2">
              <select
                value={newVendor.readinessStatus}
                onChange={(e) =>
                  setNewVendor({ ...newVendor, readinessStatus: e.target.value })
                }
                className="flex-1 rounded-xl border border-zinc-300 px-2.5 py-2 text-xs bg-white"
              >
                <option value="Ready">Ready</option>
                <option value="In Progress">In Progress</option>
              </select>
              <button
                type="button"
                onClick={handleCreateVendor}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#111111] rounded-full hover:bg-zinc-800"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setAddingNew(false)}
                className="px-3 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 rounded-full hover:bg-zinc-200"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Vendor Matrix Table */}
      <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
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
                <th className="py-3 px-3 whitespace-nowrap text-right">View Terminals</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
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
                        ? 'bg-amber-50/60 hover:bg-amber-50'
                        : 'hover:bg-zinc-50'
                    }`}
                  >
                    <td className="py-2.5 px-3 tabular-nums text-zinc-500">{index + 1}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#111111] whitespace-nowrap">
                      {vendor.vendorName}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draft.qd6Support}
                          onChange={(e) =>
                            setDraft({ ...draft, qd6Support: e.target.value })
                          }
                          className="rounded-lg border border-zinc-300 px-2 py-1 text-xs bg-white"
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
                          className="rounded-lg border border-zinc-300 px-2 py-1 text-xs bg-white"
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
                          className="rounded-lg border border-zinc-300 px-2 py-1 text-xs bg-white"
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
                          className="w-full rounded-lg border border-[#2d5c86] px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
                        />
                      ) : vendor.contactPerson ? (
                        <span className="text-zinc-800">{vendor.contactPerson}</span>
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
                          className="text-amber-700 font-medium hover:underline disabled:text-zinc-400 disabled:no-underline disabled:cursor-not-allowed"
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
                          className="w-full rounded-lg border border-[#2d5c86] px-2 py-1 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
                        />
                      ) : vendor.contactNumber ? (
                        <span className="font-mono tabular-nums text-zinc-700">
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
                          className="text-amber-700 font-medium hover:underline disabled:text-zinc-400 disabled:no-underline disabled:cursor-not-allowed"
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
                          className="w-full rounded-lg border border-zinc-300 px-2 py-1 text-xs"
                        />
                      ) : (
                        <span className="text-zinc-700">{vendor.terminalSupport}</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={draft.integrationMethod}
                          onChange={(e) =>
                            setDraft({ ...draft, integrationMethod: e.target.value })
                          }
                          className="rounded-lg border border-zinc-300 px-2 py-1 text-xs bg-white"
                        >
                          {masterLists.integrationMethod.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-zinc-700">{vendor.integrationMethod}</span>
                      )}
                    </td>

                    <td className="py-2 px-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewTerminals(vendor.vendorName, 'live')}
                          className="px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 border border-[#2d5c86]/25 hover:bg-[#2d5c86]/15 tabular-nums"
                        >
                          Live ({liveCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewTerminals(vendor.vendorName, 'uat')}
                          className="px-2.5 py-1 rounded-full text-xs font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 hover:bg-zinc-200 tabular-nums"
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
                            className="p-1.5 rounded-full bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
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
                          className="p-1.5 rounded-full text-zinc-600 hover:text-[#111111] hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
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
                  <td colSpan={11} className="py-12 text-center text-sm text-[#52525b]">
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
