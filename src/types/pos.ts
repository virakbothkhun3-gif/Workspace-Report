export type NavSection =
  | 'dashboard'
  | 'uat'
  | 'live'
  | 'monthlyInstaller'
  | 'zoneSchedule'
  | 'monthlyPin'
  | 'onSiteAction'
  | 'duplicateAlerts'
  | 'vendors'
  | 'lists'
  | 'users'
  | 'activityLog';

export type AgingStatus =
  | '<= 90 Days'
  | '91-180 Days'
  | '181-365 Days'
  | '> 1 Year'
  | 'No Install Date'
  | 'Returned';

export interface UatTerminal {
  id: string;
  no: number;
  serialNumber: string;
  mid: string;
  terminalType: string;
  terminalName: string;
  systemName: string;
  posTestStatus: string;
  posType: string;
  testingReason: string;
  integrationMethod: string;
  installDate: string; // YYYY-MM-DD or ''
  returnDate: string; // YYYY-MM-DD or ''
  installBy: string;
  branchCode: string;
  branchName: string;
  telegramGroup: string;
  remarks: string;
}

export interface LiveTerminal {
  id: string;
  no: number;
  month: string;
  posType: string;
  outletName: string;
  address: string;
  mid: string;
  tid: string;
  location: string;
  serviceType: string;
  merchantType: string;
  systemCompany: string;
  status: 'LIVE' | 'PENDING' | 'INACTIVE' | string;
  integratedDate: string; // YYYY-MM-DD
  installerName: string;
  branchCode: string;
  branchName: string;
  groupTelegram: string;
  remark: string;
}

export interface VendorInfo {
  id: string;
  vendorName: string;
  qd6Support: 'Working' | 'Not working' | string;
  q2ProSupport: 'Working' | 'Not working' | string;
  readinessStatus: 'Ready' | 'In Progress' | string;
  contactPerson: string;
  contactNumber: string;
  terminalSupport: string;
  integrationMethod: string;
  remark?: string;
}

export interface MerchantPinChangeRecord {
  id: string;
  month: string;
  changeDate: string; // YYYY-MM-DD
  outletName: string;
  mid: string;
  tid: string;
  posType: string;
  branchCode: string;
  branchName: string;
  handledBy: string;
  pinAction: 'Change Merchant PIN' | 'Reset Merchant PIN' | 'Unlock PIN' | 'Initial PIN Setup' | string;
  status: 'Completed' | 'Pending' | 'Verified' | string;
  remark: string;
}

export interface OnSiteActionRecord {
  id: string;
  no: number;
  requestDate: string; // YYYY-MM-DD
  terminalName: string;
  serialNumber: string;
  location: string;
  issueRequestType: string;
  status: 'Pending' | 'In Progress' | 'Completed' | 'Cancelled' | string;
  actionDate: string; // YYYY-MM-DD or ''
  actionBy: string;
  branchCode: string;
  branchName?: string;
  remark?: string;
}

export interface InstallerReportRecord {
  id: string;
  no: number;
  types: string;
  batteryType?: string; // 'Non-Battery' | ''
  serialNumber: string;
  tid: string;
  mid: string;
  merchantName: string;
  installType?: string; // 'New Install' | 'Replace' | ''
  location: string;
  status: string;
  address: string;
  posStand: string;
  posStandInstallDate: string; // YYYY-MM-DD or ''
  chargingDock: string;
  simCard: string;
  merchantStatus: string;
  installDate: string; // YYYY-MM-DD or ''
  installBy: string;
  zoneLead: string;
  branchCode: string;
  branchName: string;
  remark?: string;
}

export interface MasterLists {
  systemTeam: string[];
  installBy: string[];
  zoneLead: string[];
  posTestStatus: string[];
  integrationMethod: string[];
  merchantType: string[];
  posType: string[];
  liveStatus: string[];
  branches: string[];
}

export type MasterListKey = keyof MasterLists;

export type ActivityLogAction = 'created' | 'updated' | 'deleted' | 'imported' | 'reset';

export interface ActivityFieldChange {
  field: string;
  before: string;
  after: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string; // ISO string
  userName: string;
  username: string;
  userRole: 'admin' | 'operator' | 'viewer';
  section: string;
  action: ActivityLogAction;
  target: string;
  summary?: string;
  changes?: ActivityFieldChange[];
}

export interface SavedDuplicateAlert {
  key: string;
  kind: 'mid' | 'serial' | 'mismatch';
  mismatchType?: 'different' | 'conflict';
  label: string;
  reason?: string;
  records: InstallerReportRecord[];
  liveMatches?: LiveTerminal[];
  firstDetectedAt: string; // ISO string
  lastDetectedAt: string; // ISO string
  isActive: boolean;
}

export interface ZoneScheduleRecord {
  id: string;
  no: number;
  scheduleDate: string; // YYYY-MM-DD (kept in sync with actionDate)
  actionDate?: string; // YYYY-MM-DD
  timeSlot: string;
  zoneName: string; // kept in sync with projectName
  projectName?: string;
  serialNumber?: string;
  tid?: string;
  mid?: string;
  merchantOutlet?: string;
  location?: string;
  address?: string;
  zoneLead: string;
  assignedStaff: string;
  branchCode: string;
  branchName: string;
  targetCount: number;
  status: 'Scheduled' | 'In Progress' | 'Completed' | 'On Hold' | string;
  remark: string;
}

export interface PosWorkspaceState {
  uatTerminals: UatTerminal[];
  liveTerminals: LiveTerminal[];
  vendors: VendorInfo[];
  masterLists: MasterLists;
  merchantPinLogs?: MerchantPinChangeRecord[];
  onSiteActions?: OnSiteActionRecord[];
  installerReports?: InstallerReportRecord[];
  zoneSchedules?: ZoneScheduleRecord[];
  savedDuplicateAlerts?: SavedDuplicateAlert[];
  dismissedDuplicateAlertKeys?: string[];
  activityLogs?: ActivityLogEntry[];
  lastUpdated: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}
