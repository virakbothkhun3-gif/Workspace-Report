import type { AuthUser } from '../../shared/authCrypto';
import type {
  ActivityFieldChange,
  ActivityLogAction,
  ActivityLogEntry,
  InstallerReportRecord,
  LiveTerminal,
  MerchantPinChangeRecord,
  OnSiteActionRecord,
  UatTerminal,
  VendorInfo,
  ZoneScheduleRecord,
} from '../types/pos';

export const MAX_ACTIVITY_LOGS = 400;

function formatLogValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  const str = String(value).replace(/\s+/g, ' ').trim();
  if (!str) return '—';
  return str.length > 90 ? `${str.slice(0, 87)}...` : str;
}

export function diffObjectFields<T extends Record<string, unknown>>(
  before: Partial<T>,
  after: Partial<T>,
  labels: Partial<Record<keyof T, string>>
): ActivityFieldChange[] {
  const changes: ActivityFieldChange[] = [];
  for (const key of Object.keys(labels) as Array<keyof T>) {
    const label = labels[key];
    if (!label) continue;
    const prevVal = String(before[key] ?? '').trim();
    const nextVal = String(after[key] ?? '').trim();
    if (prevVal === nextVal) continue;
    changes.push({
      field: label,
      before: formatLogValue(prevVal),
      after: formatLogValue(nextVal),
    });
  }
  return changes;
}

export interface CreateActivityInput {
  section: string;
  action: ActivityLogAction;
  target: string;
  summary?: string;
  changes?: ActivityFieldChange[];
}

export function createActivityEntry(
  user: Pick<AuthUser, 'name' | 'username' | 'role'>,
  input: CreateActivityInput
): ActivityLogEntry {
  const id = `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    timestamp: new Date().toISOString(),
    userName: user.name?.trim() || user.username || 'Unknown',
    username: user.username || 'unknown',
    userRole: user.role,
    section: input.section,
    action: input.action,
    target: input.target.trim() || 'Record',
    ...(input.summary?.trim() ? { summary: input.summary.trim() } : {}),
    ...(input.changes && input.changes.length > 0 ? { changes: input.changes.slice(0, 20) } : {}),
  };
}

export function appendActivityLog(
  existing: ActivityLogEntry[] | undefined,
  entry: ActivityLogEntry
): ActivityLogEntry[] {
  const list = Array.isArray(existing) ? existing : [];
  return [entry, ...list].slice(0, MAX_ACTIVITY_LOGS);
}

export const UAT_FIELD_LABELS: Partial<Record<keyof UatTerminal, string>> = {
  serialNumber: 'Serial Number',
  mid: 'MID',
  terminalType: 'Terminal Type',
  terminalName: 'Terminal Name',
  systemName: 'System Team',
  posTestStatus: 'Test Status',
  posType: 'POS Type',
  testingReason: 'Testing Reason',
  integrationMethod: 'Integration Method',
  installDate: 'Install Date',
  returnDate: 'Return Date',
  installBy: 'Install by',
  branchCode: 'Branch Code',
  branchName: 'Branch Name',
  telegramGroup: 'Telegram Group',
  remarks: 'Remarks',
};

export const LIVE_FIELD_LABELS: Partial<Record<keyof LiveTerminal, string>> = {
  month: 'Month',
  posType: 'POS Type',
  outletName: 'Outlet Name',
  address: 'Address',
  mid: 'MID',
  tid: 'TID',
  location: 'Location',
  serviceType: 'Service Type',
  merchantType: 'Merchant Type',
  systemCompany: 'System Company',
  status: 'Status',
  integratedDate: 'Integrated Date',
  installerName: 'Installer Name',
  branchCode: 'Branch Code',
  branchName: 'Branch Name',
  groupTelegram: 'Telegram Group',
  remark: 'Remark',
};

export const INSTALLER_FIELD_LABELS: Partial<Record<keyof InstallerReportRecord, string>> = {
  types: 'Type',
  batteryType: 'Battery Type',
  serialNumber: 'Serial Number',
  tid: 'TID',
  mid: 'MID',
  merchantName: 'Merchant Outlet',
  installType: 'Install Type',
  location: 'Location',
  status: 'Status',
  address: 'Address',
  posStand: 'POS Stand',
  posStandInstallDate: 'POS Stand Install Date',
  chargingDock: 'Charging Dock',
  simCard: 'SIM Card',
  merchantStatus: 'Merchant Status',
  installDate: 'Install Date',
  installBy: 'Install by',
  zoneLead: 'Zone Lead',
  branchCode: 'Branch Code',
  branchName: 'Branch Name',
  remark: 'Remark',
};

export const PIN_LOG_FIELD_LABELS: Partial<Record<keyof MerchantPinChangeRecord, string>> = {
  month: 'Month',
  changeDate: 'Change Date',
  outletName: 'Outlet Name',
  mid: 'MID',
  tid: 'TID',
  posType: 'POS Type',
  branchCode: 'Branch Code',
  branchName: 'Branch Name',
  handledBy: 'Handled By',
  pinAction: 'PIN Action',
  status: 'Status',
  remark: 'Remark',
};

export const ON_SITE_ACTION_FIELD_LABELS: Partial<Record<keyof OnSiteActionRecord, string>> = {
  requestDate: 'Request Date',
  terminalName: 'Terminal Name',
  serialNumber: 'Serial Number',
  location: 'Location',
  issueRequestType: 'Issue/Request Type',
  status: 'Status',
  actionDate: 'Action Date',
  actionBy: 'Action By',
  branchCode: 'Branch Code',
  branchName: 'Branch Name',
  remark: 'Remark',
};

export const ZONE_SCHEDULE_FIELD_LABELS: Partial<Record<keyof ZoneScheduleRecord, string>> = {
  scheduleDate: 'Schedule Date',
  serialNumber: 'Serial Number',
  tid: 'TID',
  mid: 'MID',
  merchantOutlet: 'Merchant Outlet',
  location: 'Location',
  address: 'Address',
  zoneLead: 'Zone Lead',
  branchCode: 'Branch Code',
  branchName: 'Branch Name',
  actionDate: 'Action Date',
  projectName: 'Project Name',
  assignedStaff: 'Assigned Staff',
  timeSlot: 'Time Slot',
  targetCount: 'Target Units',
  status: 'Status',
  remark: 'Remark',
};

export const VENDOR_FIELD_LABELS: Partial<Record<keyof VendorInfo, string>> = {
  vendorName: 'Vendor Name',
  qd6Support: 'QD6 Support',
  q2ProSupport: 'Q2Pro Support',
  readinessStatus: 'Readiness',
  contactPerson: 'Contact Person',
  contactNumber: 'Contact Number',
  terminalSupport: 'Terminal Support',
  integrationMethod: 'Integration Method',
  remark: 'Remark',
};

export function summarizeListDiff(before: string[], after: string[]): ActivityFieldChange[] {
  const prevSet = new Set(before.map((v) => v.trim()).filter(Boolean));
  const nextSet = new Set(after.map((v) => v.trim()).filter(Boolean));
  const added = [...nextSet].filter((v) => !prevSet.has(v));
  const removed = [...prevSet].filter((v) => !nextSet.has(v));
  const changes: ActivityFieldChange[] = [];
  if (added.length > 0) {
    changes.push({
      field: 'Added Items',
      before: '—',
      after: formatLogValue(added.join(', ')),
    });
  }
  if (removed.length > 0) {
    changes.push({
      field: 'Removed Items',
      before: formatLogValue(removed.join(', ')),
      after: '—',
    });
  }
  if (changes.length === 0 && before.length !== after.length) {
    changes.push({
      field: 'Item Count',
      before: String(before.length),
      after: String(after.length),
    });
  }
  return changes;
}
