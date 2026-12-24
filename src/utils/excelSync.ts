import * as XLSX from 'xlsx';
import {
  InstallerReportRecord,
  LiveTerminal,
  MasterLists,
  MerchantPinChangeRecord,
  OnSiteActionRecord,
  PosWorkspaceState,
  UatTerminal,
  VendorInfo,
} from '../types/pos';
import { findStaffDirectoryEntry } from '../data/staffDirectory';
import { findBranchByCode, formatBranchEntry, parseBranchEntry } from './branchHelpers';
import {
  deriveBranchesFromInstallBy,
  formatInstallByEntry,
  parseInstallByEntry,
  resolveStaffMatch,
} from './staffEntryHelpers';
import {
  deduplicateInstallerRecords,
  normalizeInstallType,
  normalizeMerchantStatus,
} from './installerHelpers';
import { calculateDaysPending, getAgingStatus, normalizeLiveMonthLabel } from './uatHelpers';

function normalizeExcelDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(val).trim();
  if (!str) return '';
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num > 20000 && num < 80000) {
      const parsed = XLSX.SSF.parse_date_code(num);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
      }
    }
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);

  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    // Prefer DD/MM/YYYY if first part > 12 or standard regional format
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return '';
}

function normHeader(val: unknown): string {
  return String(val ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sheetToSmartObjects(
  sheet: XLSX.WorkSheet,
  expectedHeaders: string[]
): Array<Record<string, unknown>> {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });
  if (matrix.length === 0) return [];

  const expectedSet = expectedHeaders.map((h) => h.toLowerCase());
  let bestRowIdx = 0;
  let bestScore = -1;

  const scanLimit = Math.min(matrix.length, 20);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    const normalizedCells = row.map((c) => normHeader(c));
    let score = 0;
    for (const exp of expectedSet) {
      if (normalizedCells.some((cell) => cell === exp || cell.includes(exp))) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }

  const headerRow = (matrix[bestRowIdx] || []).map((cell, colIdx) => {
    const cleaned = String(cell ?? '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || `__col_${colIdx}`;
  });

  const objects: Array<Record<string, unknown>> = [];
  for (let r = bestRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const hasAnyValue = row.some((v) => v !== '' && v !== null && v !== undefined);
    if (!hasAnyValue) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headerRow.length; c++) {
      obj[headerRow[c]] = row[c] ?? '';
    }
    objects.push(obj);
  }
  return objects;
}

function getRawField(row: Record<string, unknown>, keys: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [key, value] of Object.entries(row)) {
    lowerMap.set(normHeader(key), value);
  }
  for (const k of keys) {
    const target = normHeader(k);
    const val = lowerMap.get(target);
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return '';
}

function getField(row: Record<string, unknown>, keys: string[]): string {
  const raw = getRawField(row, keys);
  if (raw === undefined || raw === null) return '';
  return String(raw).trim();
}

function resolveStaffId(name: string, installByList?: string[]): string {
  const key = name.trim().toLowerCase();
  if (!key) return '';
  if (installByList) {
    for (const raw of installByList) {
      const parsed = parseInstallByEntry(raw);
      if (parsed.name.toLowerCase() === key && parsed.staffId) {
        return parsed.staffId;
      }
    }
  }
  return findStaffDirectoryEntry(name)?.staffId ?? '';
}

export function exportStaffToFile(installByItems: string[], format: 'xlsx' | 'csv') {
  const sheetData = installByItems.map((raw) => {
    const parsed = parseInstallByEntry(raw);
    return {
      'Staff ID': parsed.staffId,
      Name: parsed.name,
      'BRANCH CODE': parsed.branchCode,
      'BRANCHES NAME': parsed.branchName,
    };
  });

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Install by');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Install_By_Staff_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Install_By_Staff_${dateTag}.xlsx`);
  }
}

export function exportUatToFile(
  rows: UatTerminal[],
  format: 'xlsx' | 'csv',
  installByList?: string[]
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    'Serial Number': r.serialNumber,
    MID: r.mid,
    'Terminal Type': r.terminalType,
    'Terminal Name': r.terminalName,
    'System Name': r.systemName,
    'POS Test Status': r.posTestStatus,
    'POS Type': r.posType,
    'Testing Reason': r.testingReason,
    'Integration Method': r.integrationMethod,
    'Install Date': r.installDate,
    'Return Date': r.returnDate,
    'Staff ID': resolveStaffId(r.installBy, installByList),
    'Install By': r.installBy,
    'BRANCH CODE': r.branchCode,
    'BRANCHES NAME': r.branchName,
    'Telegram Group / Channel': r.telegramGroup,
    Remarks: r.remarks,
    'Days Pending': calculateDaysPending(r.installDate, r.returnDate) ?? '',
    'Aging Status': getAgingStatus(r),
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'POS UAT');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `POS_UAT_Export_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `POS_UAT_Export_${dateTag}.xlsx`);
  }
}

export function exportLiveToFile(
  rows: LiveTerminal[],
  format: 'xlsx' | 'csv',
  installByList?: string[]
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    Month: normalizeLiveMonthLabel(r.month, r.integratedDate),
    'POS Type': r.posType,
    'Outlet Name': r.outletName,
    Address: r.address,
    MID: r.mid,
    TID: r.tid,
    Location: r.location,
    'Service Type': r.serviceType,
    'Merchant Type': r.merchantType,
    'System Company': r.systemCompany,
    Status: r.status,
    'Integrated Date': r.integratedDate,
    'Staff ID': resolveStaffId(r.installerName, installByList),
    'Install By': r.installerName,
    'BRANCH CODE': r.branchCode,
    'BRANCHES NAME': r.branchName,
    'Group Telegram': r.groupTelegram,
    Remark: r.remark,
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Integration');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Live_Terminals_Export_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Live_Terminals_Export_${dateTag}.xlsx`);
  }
}

export function exportMonthlyReportToFile(
  rows: Array<{
    monthLabel: string;
    liveTotal: number;
    liveActive: number;
    livePending: number;
    liveInactive: number;
    uatIssued: number;
    uatReturned: number;
    topPosType: string;
    topSystemCompany: string;
    topLocation: string;
  }>,
  format: 'xlsx' | 'csv'
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    Month: r.monthLabel,
    'Live Added': r.liveTotal,
    LIVE: r.liveActive,
    PENDING: r.livePending,
    INACTIVE: r.liveInactive,
    'UAT Issued': r.uatIssued,
    'UAT Returned': r.uatReturned,
    'Top POS Type': r.topPosType,
    'Top System Company': r.topSystemCompany,
    'Top Location': r.topLocation,
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Report');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Monthly_POS_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Monthly_POS_Report_${dateTag}.xlsx`);
  }
}

export function exportMonthlyInstallerToFile(
  rows: Array<{
    installerName: string;
    staffId: string;
    branchLabel: string;
    liveTotal: number;
    liveActive: number;
    livePending: number;
    liveInactive: number;
    uatIssued: number;
    uatReturned: number;
    topPosType: string;
  }>,
  periodLabel: string,
  format: 'xlsx' | 'csv'
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    Period: periodLabel,
    'Staff ID': r.staffId,
    'Installer Name': r.installerName,
    Branch: r.branchLabel,
    'Live Total': r.liveTotal,
    LIVE: r.liveActive,
    PENDING: r.livePending,
    INACTIVE: r.liveInactive,
    'UAT Issued': r.uatIssued,
    'UAT Returned': r.uatReturned,
    'Top POS Model': r.topPosType,
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Installer');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Monthly_Installer_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Monthly_Installer_Report_${dateTag}.xlsx`);
  }
}

function parseImportedMerchantName(
  rawName: string,
  rawInstallType: string
): { merchantName: string; installType: 'New Install' | 'Replace' | '' } {
  const trimmed = (rawName || '').trim();
  const explicitType = normalizeInstallType(rawInstallType);
  const match = trimmed.match(/^(.*?)\s*\((New Install|Replace)\)\s*$/i);
  if (match) {
    const inferredType: 'New Install' | 'Replace' =
      match[2].toLowerCase() === 'replace' ? 'Replace' : 'New Install';
    return {
      merchantName: match[1].trim(),
      installType: explicitType || inferredType,
    };
  }
  return {
    merchantName: trimmed,
    installType: explicitType,
  };
}

export function exportInstallerReportTableToFile(
  rows: InstallerReportRecord[],
  format: 'xlsx' | 'csv'
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    TYPES: r.types,
    'Serial Number': r.serialNumber,
    TID: r.tid,
    MID: r.mid,
    'Merchant Outlet': r.merchantName,
    'Install Type': normalizeInstallType(r.installType),
    Location: r.location,
    Status: r.status,
    Address: r.address,
    'POS STAND': r.posStand,
    'INSTALL DATE (POS STAND)': r.posStandInstallDate,
    'Charging Dock': r.chargingDock,
    'Sim CARD': r.simCard,
    'MERCHANT STATUS': r.merchantStatus,
    'Install date': r.installDate,
    'Install by': r.installBy,
    'Zone Lead': r.zoneLead ?? '',
    'Branch Code': r.branchCode,
    'Branch Name': r.branchName,
    Remark: r.remark ?? '',
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Installer Name');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Installer_Name_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Installer_Name_Report_${dateTag}.xlsx`);
  }
}

export function exportMerchantPinToFile(
  rows: MerchantPinChangeRecord[],
  format: 'xlsx' | 'csv',
  installByList?: string[]
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    Month: normalizeLiveMonthLabel(r.month, r.changeDate),
    'Change Date': r.changeDate,
    'Outlet Name': r.outletName,
    MID: r.mid,
    TID: r.tid,
    'POS Type': r.posType,
    'PIN Action': r.pinAction,
    Status: r.status,
    'Staff ID': resolveStaffId(r.handledBy, installByList),
    'Handled By': r.handledBy,
    'BRANCH CODE': r.branchCode,
    'BRANCHES NAME': r.branchName,
    Remark: r.remark,
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Merchant PIN Change');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Merchant_PIN_Change_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Merchant_PIN_Change_${dateTag}.xlsx`);
  }
}

export function exportOnSiteActionsToFile(
  rows: OnSiteActionRecord[],
  format: 'xlsx' | 'csv'
) {
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    'Request Date': r.requestDate,
    'Terminal Name': r.terminalName,
    'Serial Number': r.serialNumber,
    Location: r.location,
    'Issue/Request Type': r.issueRequestType,
    Status: r.status,
    'Action date': r.actionDate,
    'Action By': r.actionBy,
    'Branch Code': r.branchCode,
    Remark: r.remark ?? '',
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'On-Site Action');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `On_Site_Action_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `On_Site_Action_${dateTag}.xlsx`);
  }
}

export function exportTerminalReportToFile(
  modelRows: Array<{
    posType: string;
    liveTotal: number;
    liveActive: number;
    livePending: number;
    liveInactive: number;
    uatTesting: number;
    uatReturned: number;
    uatOverdue: number;
    totalFleet: number;
  }>,
  branchRows: Array<{
    branchCode: string;
    branchName: string;
    liveTotal: number;
    uatIssued: number;
    uatReturned: number;
    totalHandled: number;
  }>,
  format: 'xlsx' | 'csv'
) {
  const modelSheetData = modelRows.map((r, idx) => ({
    'No.': idx + 1,
    'POS Model': r.posType,
    'Live Total': r.liveTotal,
    LIVE: r.liveActive,
    PENDING: r.livePending,
    INACTIVE: r.liveInactive,
    'UAT Testing': r.uatTesting,
    'UAT Returned': r.uatReturned,
    'UAT > 1 Year': r.uatOverdue,
    'Total Fleet': r.totalFleet,
  }));

  const wb = XLSX.utils.book_new();
  const modelWs = XLSX.utils.json_to_sheet(modelSheetData);
  XLSX.utils.book_append_sheet(wb, modelWs, 'By POS Model');

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Terminal_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const branchSheetData = branchRows.map((b, idx) => ({
      'No.': idx + 1,
      'BRANCH CODE': b.branchCode,
      'BRANCHES NAME': b.branchName,
      'Live Terminals': b.liveTotal,
      'UAT Testing': b.uatIssued,
      'UAT Returned': b.uatReturned,
      'Total Handled': b.totalHandled,
    }));
    const branchWs = XLSX.utils.json_to_sheet(branchSheetData);
    XLSX.utils.book_append_sheet(wb, branchWs, 'By Branch');
    XLSX.writeFile(wb, `Terminal_Report_${dateTag}.xlsx`);
  }
}

export function exportFullWorkbook(state: PosWorkspaceState) {
  const wb = XLSX.utils.book_new();
  const installByList = state.masterLists.installBy;

  const uatRows = state.uatTerminals.map((r, idx) => ({
    'No.': idx + 1,
    'Serial Number': r.serialNumber,
    MID: r.mid,
    'Terminal Type': r.terminalType,
    'Terminal Name': r.terminalName,
    'System Name': r.systemName,
    'POS Test Status': r.posTestStatus,
    'POS Type': r.posType,
    'Testing Reason': r.testingReason,
    'Integration Method': r.integrationMethod,
    'Install Date': r.installDate,
    'Return Date': r.returnDate,
    'Staff ID': resolveStaffId(r.installBy, installByList),
    'Install By': r.installBy,
    'BRANCH CODE': r.branchCode,
    'BRANCHES NAME': r.branchName,
    'Telegram Group / Channel': r.telegramGroup,
    Remarks: r.remarks,
    'Days Pending': calculateDaysPending(r.installDate, r.returnDate) ?? '',
    'Aging Status': getAgingStatus(r),
  }));

  const liveRows = state.liveTerminals.map((r, idx) => ({
    'No.': idx + 1,
    Month: normalizeLiveMonthLabel(r.month, r.integratedDate),
    'POS Type': r.posType,
    'Outlet Name': r.outletName,
    Address: r.address,
    MID: r.mid,
    TID: r.tid,
    Location: r.location,
    'Service Type': r.serviceType,
    'Merchant Type': r.merchantType,
    'System Company': r.systemCompany,
    Status: r.status,
    'Integrated Date': r.integratedDate,
    'Staff ID': resolveStaffId(r.installerName, installByList),
    'Install By': r.installerName,
    'BRANCH CODE': r.branchCode,
    'BRANCHES NAME': r.branchName,
    'Group Telegram': r.groupTelegram,
    Remark: r.remark,
  }));

  const vendorRows = state.vendors.map((v) => ({
    'Vendor / System Name': v.vendorName,
    'QD6 Support': v.qd6Support,
    'Q2Pro Support': v.q2ProSupport,
    'Readiness Status': v.readinessStatus,
    'Contact Person': v.contactPerson,
    'Contact Number': v.contactNumber,
    'Terminal Support': v.terminalSupport,
    'Integration Method': v.integrationMethod,
    Remark: v.remark ?? '',
  }));

  const installByRows = installByList.map((raw) => {
    const parsed = parseInstallByEntry(raw);
    return {
      'Staff ID': parsed.staffId,
      Name: parsed.name,
      'BRANCH CODE': parsed.branchCode,
      'BRANCHES NAME': parsed.branchName,
    };
  });

  const branches = state.masterLists.branches ?? [];
  const zoneLeads = state.masterLists.zoneLead ?? [];
  const maxLen = Math.max(
    state.masterLists.systemTeam.length,
    state.masterLists.installBy.length,
    zoneLeads.length,
    state.masterLists.posTestStatus.length,
    state.masterLists.integrationMethod.length,
    state.masterLists.merchantType.length,
    state.masterLists.posType.length,
    state.masterLists.liveStatus.length,
    branches.length
  );
  const listRows = Array.from({ length: maxLen }, (_, i) => ({
    'System Team': state.masterLists.systemTeam[i] ?? '',
    'Install By': state.masterLists.installBy[i] ?? '',
    'Zone Lead': zoneLeads[i] ?? '',
    'POS Test Status': state.masterLists.posTestStatus[i] ?? '',
    'Integration Method': state.masterLists.integrationMethod[i] ?? '',
    'Merchant Type': state.masterLists.merchantType[i] ?? '',
    'POS Type': state.masterLists.posType[i] ?? '',
    'Live Status': state.masterLists.liveStatus[i] ?? '',
    Branches: branches[i] ?? '',
  }));

  const installerRows = (state.installerReports ?? []).map((r, idx) => ({
    'No.': idx + 1,
    TYPES: r.types,
    'Serial Number': r.serialNumber,
    TID: r.tid,
    MID: r.mid,
    'Merchant Outlet': r.merchantName,
    'Install Type': normalizeInstallType(r.installType),
    Location: r.location,
    Status: r.status,
    Address: r.address,
    'POS STAND': r.posStand,
    'INSTALL DATE (POS STAND)': r.posStandInstallDate,
    'Charging Dock': r.chargingDock,
    'Sim CARD': r.simCard,
    'MERCHANT STATUS': r.merchantStatus,
    'Install date': r.installDate,
    'Install by': r.installBy,
    'Zone Lead': r.zoneLead ?? '',
    'Branch Code': r.branchCode,
    'Branch Name': r.branchName,
    Remark: r.remark ?? '',
  }));

  const onSiteRows = (state.onSiteActions ?? []).map((r, idx) => ({
    'No.': idx + 1,
    'Request Date': r.requestDate,
    'Terminal Name': r.terminalName,
    'Serial Number': r.serialNumber,
    Location: r.location,
    'Issue/Request Type': r.issueRequestType,
    Status: r.status,
    'Action date': r.actionDate,
    'Action By': r.actionBy,
    'Branch Code': r.branchCode,
    Remark: r.remark ?? '',
  }));

  const onSiteHeaders = [
    'No.',
    'Request Date',
    'Terminal Name',
    'Serial Number',
    'Location',
    'Issue/Request Type',
    'Status',
    'Action date',
    'Action By',
    'Branch Code',
    'Remark',
  ];
  const onSiteSheet =
    onSiteRows.length > 0
      ? XLSX.utils.json_to_sheet(onSiteRows, { header: onSiteHeaders })
      : XLSX.utils.aoa_to_sheet([onSiteHeaders]);

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(uatRows), 'POS UAT');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(liveRows), 'Integration');
  if (installerRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(installerRows), 'Installer Name');
  }
  XLSX.utils.book_append_sheet(wb, onSiteSheet, 'On-Site Action');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vendorRows), 'Vendor Information');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(installByRows), 'Install by');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listRows), 'List');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `POS_Integration_UAT_Report_${dateTag}.xlsx`);
}

function deduplicateCleanStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const cleaned = raw
      .replace(/^\uFEFF/, '')
      .replace(/^[\d]+[.)\]]\s+/, '')
      .replace(/^[-•*]\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

const EXACT_STAFF_HEADERS = new Set([
  'install by',
  'installed by',
  'installer name',
  'staff name',
  'employee name',
  'full name',
  'technician name',
  'member name',
  'english name',
  'latin name',
]);

const SECONDARY_EXACT_STAFF_HEADERS = new Set([
  'installer',
  'staff',
  'employee',
  'technician',
  'name',
]);

const NON_STAFF_HEADER_KEYWORDS = [
  'branch',
  'terminal',
  'outlet',
  'merchant',
  'system',
  'vendor',
  'company',
  'group',
  'telegram',
  'phone',
  'tel',
  'email',
  'mail',
  'address',
  'location',
  'province',
  'city',
  'status',
  'date',
  'remark',
  'note',
  'serial',
  'mid',
  'tid',
  'pos type',
  'method',
  'service',
  'reason',
  'file',
  'department',
  'dept',
  'position',
  'role',
  'title',
  'gender',
  'sex',
];

const IGNORED_HEADER_TOKENS = new Set([
  'no',
  'no.',
  '#',
  'id',
  'staff id',
  'emp id',
  'employee id',
  'first name',
  'last name',
  'full name',
  'staff name',
  'employee name',
  'installer name',
  'install by',
  'installed by',
  'installer',
  'staff',
  'employee',
  'technician',
  'name',
  'branch code',
  'branches code',
  'branch name',
  'branches name',
  'branch',
  'branches',
]);

function scoreStaffHeader(cellNorm: string): number {
  if (!cellNorm) return 0;
  if (EXACT_STAFF_HEADERS.has(cellNorm)) return 100;
  if (SECONDARY_EXACT_STAFF_HEADERS.has(cellNorm)) return 80;
  if (/\b(id|code|no|number|num)\b/.test(cellNorm)) return 0;
  if (NON_STAFF_HEADER_KEYWORDS.some((kw) => cellNorm.includes(kw))) return 0;
  if (
    ['staff name', 'installer name', 'employee name', 'full name', 'install by'].some((h) =>
      cellNorm.includes(h)
    )
  ) {
    return 60;
  }
  if (['installer', 'staff', 'technician', 'name'].some((h) => cellNorm.includes(h))) {
    return 40;
  }
  return 0;
}

const NON_NAME_PLACEHOLDERS = new Set(['tbc', 'n/a', 'na', 'none', 'null', '-', '—', '--']);

export function parseStaffNamesFromText(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .flatMap((line) => {
      const trimmed = line.replace(/^\uFEFF/, '').trim();
      if (!trimmed) return [];
      if (trimmed.includes('|')) {
        const parsed = parseInstallByEntry(trimmed);
        if (!parsed.name || IGNORED_HEADER_TOKENS.has(normHeader(parsed.name))) return [];
        return [formatInstallByEntry(parsed)];
      }
      if (trimmed.includes('\t')) {
        const cols = trimmed.split('\t').map((c) => c.trim());
        const nonEmptyCols = cols.filter(Boolean);
        // 4-column format: Staff ID | Staff Name | Branch Code | Branch Name
        if (nonEmptyCols.length >= 2) {
          const col0Lower = normHeader(cols[0] ?? '');
          const col1 = cols[1] ?? '';
          const col1Lower = normHeader(col1);
          const col0LooksLikeId =
            /^\d+$/.test(cols[0] ?? '') ||
            NON_NAME_PLACEHOLDERS.has(col0Lower) ||
            /^[a-z]{1,6}[-_]?\d+$/i.test(cols[0] ?? '');
          if (
            col0LooksLikeId &&
            col1 &&
            !NON_NAME_PLACEHOLDERS.has(col1Lower) &&
            !IGNORED_HEADER_TOKENS.has(col1Lower)
          ) {
            return [
              formatInstallByEntry({
                staffId: cols[0] ?? '',
                name: col1,
                branchCode: cols[2] ?? '',
                branchName: cols[3] ?? '',
              }),
            ];
          }
        }
        const textCol = nonEmptyCols.find((c) => {
          const lower = normHeader(c);
          return (
            !/^\d+$/.test(c) &&
            !NON_NAME_PLACEHOLDERS.has(lower) &&
            !IGNORED_HEADER_TOKENS.has(lower)
          );
        });
        return textCol ? [textCol] : [];
      }
      if (trimmed.includes(';')) {
        return trimmed.split(';');
      }
      return [trimmed];
    });

  // Deduplicate by staff name (case-insensitive)
  const seenNames = new Set<string>();
  const result: string[] = [];
  for (const item of lines) {
    const cleaned = item
      .replace(/^\uFEFF/, '')
      .replace(/^[\d]+[.)\]]\s+/, '')
      .replace(/^[-•*]\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    const parsed = parseInstallByEntry(cleaned);
    const lower = normHeader(parsed.name);
    if (!lower || IGNORED_HEADER_TOKENS.has(lower) || NON_NAME_PLACEHOLDERS.has(lower)) {
      continue;
    }
    if (!seenNames.has(lower)) {
      seenNames.add(lower);
      result.push(formatInstallByEntry(parsed));
    }
  }
  return result;
}

function extractStaffNamesFromSheet(sheet: XLSX.WorkSheet): string[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });
  if (matrix.length === 0) return [];

  // 1. Score recognized staff header columns in top 20 rows (prevents Staff ID / Branch Name false matches)
  const scanLimit = Math.min(matrix.length, 20);
  let bestMatch: { row: number; col: number; score: number } | null = null;
  let firstLastMatch: { row: number; firstCol: number; lastCol: number } | null = null;

  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    let firstCol = -1;
    let lastCol = -1;
    for (let c = 0; c < row.length; c++) {
      const cellNorm = normHeader(row[c]);
      if (cellNorm === 'first name' || cellNorm === 'firstname') firstCol = c;
      if (cellNorm === 'last name' || cellNorm === 'lastname' || cellNorm === 'surname') {
        lastCol = c;
      }
      const score = scoreStaffHeader(cellNorm);
      if (score > 0 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { row: r, col: c, score };
      }
    }
    if (firstCol >= 0 && lastCol >= 0 && !firstLastMatch) {
      firstLastMatch = { row: r, firstCol, lastCol };
    }
  }

  if (bestMatch) {
    const headerRow = matrix[bestMatch.row] || [];
    const staffIdCol = headerRow.findIndex((cell) =>
      ['staff id', 'emp id', 'employee id', 'id'].includes(normHeader(cell))
    );
    const branchCodeCol = headerRow.findIndex((cell) =>
      ['branch code', 'branch id', 'br code', 'branch no', 'branches code'].includes(
        normHeader(cell)
      )
    );
    const branchNameCol = headerRow.findIndex((cell) =>
      ['branches name', 'branch name', 'branch', 'office name'].includes(normHeader(cell))
    );

    const colVals: string[] = [];
    const seen = new Set<string>();
    for (let rr = bestMatch.row + 1; rr < matrix.length; rr++) {
      const row = matrix[rr] || [];
      const val = String(row[bestMatch.col] ?? '').trim();
      if (
        val &&
        !/^\d+([.,]\d+)?$/.test(val) &&
        !IGNORED_HEADER_TOKENS.has(normHeader(val)) &&
        !NON_NAME_PLACEHOLDERS.has(normHeader(val))
      ) {
        const staffId = staffIdCol >= 0 ? String(row[staffIdCol] ?? '').trim() : '';
        const branchCode = branchCodeCol >= 0 ? String(row[branchCodeCol] ?? '').trim() : '';
        const branchName = branchNameCol >= 0 ? String(row[branchNameCol] ?? '').trim() : '';
        const formatted =
          staffId || branchCode || branchName
            ? formatInstallByEntry({ staffId, name: val, branchCode, branchName })
            : formatInstallByEntry(parseInstallByEntry(val));
        const key = parseInstallByEntry(formatted).name.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          colVals.push(formatted);
        }
      }
    }
    if (colVals.length > 0) return colVals;
  }

  if (firstLastMatch) {
    const combinedVals: string[] = [];
    for (let rr = firstLastMatch.row + 1; rr < matrix.length; rr++) {
      const row = matrix[rr] || [];
      const first = String(row[firstLastMatch.firstCol] ?? '').trim();
      const last = String(row[firstLastMatch.lastCol] ?? '').trim();
      const full = `${first} ${last}`.trim();
      if (full && !IGNORED_HEADER_TOKENS.has(normHeader(full))) {
        combinedVals.push(full);
      }
    }
    const cleaned = deduplicateCleanStrings(combinedVals);
    if (cleaned.length > 0) return cleaned;
  }

  // 2. Fallback: headerless sheet (pick column with most non-numeric text entries)
  const maxCols = matrix.reduce((max, row) => Math.max(max, (row || []).length), 0);
  let bestCol = -1;
  let bestCount = 0;
  for (let c = 0; c < maxCols; c++) {
    let textCount = 0;
    for (const row of matrix) {
      const val = String((row || [])[c] ?? '').trim();
      if (
        val &&
        !/^\d+([.,]\d+)?$/.test(val) &&
        !IGNORED_HEADER_TOKENS.has(normHeader(val))
      ) {
        textCount++;
      }
    }
    if (textCount > bestCount) {
      bestCount = textCount;
      bestCol = c;
    }
  }

  if (bestCol >= 0 && bestCount > 0) {
    const vals: string[] = [];
    for (const row of matrix) {
      const val = String((row || [])[bestCol] ?? '').trim();
      if (
        val &&
        !/^\d+([.,]\d+)?$/.test(val) &&
        !IGNORED_HEADER_TOKENS.has(normHeader(val))
      ) {
        vals.push(val);
      }
    }
    return deduplicateCleanStrings(vals);
  }

  return [];
}

export function extractStaffNamesFromWorkbook(wb: XLSX.WorkBook): string[] {
  const preferredSheets = wb.SheetNames.filter((name) =>
    [
      'install by',
      'staff',
      'staff list',
      'installer',
      'installers',
      'employee',
      'employees',
      'team',
      'list',
    ].some((k) => normHeader(name).includes(k))
  );
  const searchOrder = preferredSheets.length > 0 ? preferredSheets : wb.SheetNames;
  for (const name of searchOrder) {
    const names = extractStaffNamesFromSheet(wb.Sheets[name]);
    if (names.length > 0) return names;
  }
  return [];
}

export async function parseStaffListFile(file: File): Promise<string[]> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.tsv')) {
    const text = await file.text();
    return parseStaffNamesFromText(text);
  }
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  return extractStaffNamesFromWorkbook(wb);
}

export async function parseWorkbookFile(
  file: File,
  fallback: PosWorkspaceState
): Promise<{
  nextState: PosWorkspaceState;
  importedSheets: string[];
  availableSheets: string[];
}> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.tsv')) {
    const names = parseStaffNamesFromText(await file.text());
    const nextInstallBy = names.length > 0 ? names : fallback.masterLists.installBy;
    return {
      nextState: {
        ...fallback,
        masterLists: {
          ...fallback.masterLists,
          installBy: nextInstallBy,
          branches:
            names.length > 0
              ? deriveBranchesFromInstallBy(nextInstallBy, fallback.masterLists.branches)
              : fallback.masterLists.branches,
        },
        lastUpdated: new Date().toISOString(),
      },
      importedSheets: names.length > 0 ? [`Install by (${names.length})`] : [],
      availableSheets: [file.name],
    };
  }

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const importedSheets: string[] = [];

  let uatTerminals = fallback.uatTerminals;
  let liveTerminals = fallback.liveTerminals;
  let vendors = fallback.vendors;
  let installerReports = fallback.installerReports ?? [];
  let onSiteActions = fallback.onSiteActions ?? [];
  let merchantPinLogs = fallback.merchantPinLogs ?? [];
  const masterLists: MasterLists = {
    ...fallback.masterLists,
    branches: [...(fallback.masterLists.branches ?? [])],
  };

  const findSheet = (candidates: string[]) =>
    wb.SheetNames.find((n) =>
      candidates.some((c) => normHeader(n) === normHeader(c))
    );

  // Parse Master Lists first so branch auto-fill works when parsing POS UAT & Integration
  const listSheetName = findSheet(['List', 'Master Lists', 'Lists']);
  if (listSheetName) {
    const raw = sheetToSmartObjects(wb.Sheets[listSheetName], [
      'System Team',
      'Install By',
      'Zone Lead',
      'Installer Name',
      'Staff Name',
      'POS Test Status',
      'Integration Method',
      'Merchant Type',
      'POS Type',
      'Live Status',
      'Branches',
      'Branch Code',
    ]);
    const collectCol = (headers: string[], prev: string[]) => {
      const vals = Array.from(new Set(raw.map((r) => getField(r, headers)).filter(Boolean)));
      return vals.length > 0 ? vals : prev;
    };
    masterLists.systemTeam = collectCol(['System Team', 'System Company'], masterLists.systemTeam);
    masterLists.installBy = collectCol(
      [
        'Install By',
        'Installed By',
        'Installer Name',
        'Installer',
        'Staff Name',
        'Full Name',
        'Employee Name',
        'Staff',
      ],
      masterLists.installBy
    );
    masterLists.zoneLead = collectCol(['Zone Lead', 'Zone Leads', 'Region Lead'], masterLists.zoneLead);
    masterLists.posTestStatus = collectCol(['POS Test Status'], masterLists.posTestStatus);
    masterLists.integrationMethod = collectCol(
      ['Integration Method'],
      masterLists.integrationMethod
    );
    masterLists.merchantType = collectCol(['Merchant Type'], masterLists.merchantType);
    masterLists.posType = collectCol(['POS Type'], masterLists.posType);
    masterLists.liveStatus = collectCol(['Live Status', 'Status'], masterLists.liveStatus);

    const pairedBranches: string[] = [];
    for (const r of raw) {
      const code = getField(r, ['Branch Code', 'Branch ID', 'Br Code', 'Branch No']);
      const name = getField(r, ['Branch Name', 'Branches Name', 'Branch', 'Office Name']);
      if (code && name) {
        pairedBranches.push(formatBranchEntry(code, name));
      } else {
        const single = getField(r, ['Branches', 'Branch List', 'Branch']);
        if (single) pairedBranches.push(single);
      }
    }
    if (pairedBranches.length > 0) {
      masterLists.branches = Array.from(new Set(pairedBranches));
    }
    importedSheets.push('List');
  }

  // Standalone Staff / Install by sheet support
  const staffSheetName = findSheet([
    'Install by',
    'Staff',
    'Staff List',
    'Installers',
    'Installer List',
    'Employees',
    'Team',
  ]);
  if (staffSheetName) {
    const staffNames = extractStaffNamesFromSheet(wb.Sheets[staffSheetName]);
    if (staffNames.length > 0) {
      masterLists.installBy = staffNames;
      masterLists.branches = deriveBranchesFromInstallBy(staffNames, masterLists.branches);
      importedSheets.push(`${staffSheetName} (${staffNames.length} staff)`);
    }
  }

  const uatSheetName = findSheet(['POS UAT', 'UAT', 'UAT Tracker']);
  if (uatSheetName) {
    const raw = sheetToSmartObjects(wb.Sheets[uatSheetName], [
      'Serial Number',
      'Terminal Name',
      'MID',
      'Install Date',
      'System Name',
      'Install By',
      'Branch Code',
    ]);
    const parsed: UatTerminal[] = raw
      .filter(
        (r) =>
          getField(r, [
            'Serial Number',
            'Serial',
            'S/N',
            'Terminal Name',
            'Outlet Name',
            'Merchant Outlet',
            'Merchant Name',
            'MID',
            'Merchant ID',
          ]) !== ''
      )
      .map((r, i) => {
        const branchCode = getField(r, ['Branch Code', 'Branch ID', 'Br Code', 'Branch No']);
        let branchName = getField(r, ['Branch Name', 'Branches Name', 'Branch', 'Office Name']);
        if (branchCode && !branchName) {
          branchName = findBranchByCode(masterLists.branches, branchCode)?.name ?? '';
        }
        return {
          id: `uat-imp-${i + 1}`,
          no: Number(getField(r, ['No.', 'No'])) || i + 1,
          serialNumber: getField(r, ['Serial Number', 'Serial', 'S/N']),
          mid: getField(r, ['MID', 'Merchant ID']),
          terminalType: getField(r, ['Terminal Type', 'Device Type']),
          terminalName: getField(r, [
            'Terminal Name',
            'Merchant Outlet',
            'Merchant Name',
            'Outlet Name',
            'Outlet',
            'Shop Name',
          ]),
          systemName: getField(r, ['System Name', 'System', 'POS System', 'Vendor']),
          posTestStatus:
            getField(r, ['POS Test Status', 'Test Status', 'Status']) || 'Pending Integration',
          posType: getField(r, ['POS Type', 'Model', 'Terminal Model']),
          testingReason: getField(r, ['Testing Reason', 'Reason']),
          integrationMethod: getField(r, ['Integration Method', 'Method']),
          installDate: normalizeExcelDate(getRawField(r, ['Install Date', 'Installed Date'])),
          returnDate: normalizeExcelDate(getRawField(r, ['Return Date', 'Returned Date'])),
          installBy: getField(r, ['Install By', 'Installed By', 'Installer Name', 'Installer']),
          branchCode,
          branchName,
          telegramGroup: getField(r, [
            'Telegram Group / Channel',
            'Telegram Group',
            'Group Telegram',
          ]),
          remarks: getField(r, ['Remarks', 'Remark', 'Note', 'Notes']),
        };
      });
    if (parsed.length > 0) {
      uatTerminals = parsed;
      importedSheets.push(`POS UAT (${parsed.length})`);
    }
  }

  const liveSheetName = findSheet([
    'Integration',
    'Integrations Live',
    'Live Terminals',
    'Live',
  ]);
  if (liveSheetName) {
    const raw = sheetToSmartObjects(wb.Sheets[liveSheetName], [
      'TID',
      'Outlet Name',
      'MID',
      'System Company',
      'Integrated Date',
      'Location',
      'Installer Name',
      'Branch Code',
    ]);
    const parsed: LiveTerminal[] = raw
      .filter(
        (r) =>
          getField(r, ['TID', 'Terminal ID', 'Outlet Name', 'Outlet', 'MID', 'Merchant ID']) !==
          ''
      )
      .map((r, i) => {
        const integratedDate = normalizeExcelDate(
          getRawField(r, ['Integrated Date', 'Integration Date', 'Live Date', 'Date'])
        );
        const branchCode = getField(r, ['Branch Code', 'Branch ID', 'Br Code', 'Branch No']);
        let branchName = getField(r, ['Branch Name', 'Branches Name', 'Branch', 'Office Name']);
        if (branchCode && !branchName) {
          branchName = findBranchByCode(masterLists.branches, branchCode)?.name ?? '';
        }
        return {
          id: `live-imp-${i + 1}`,
          no: Number(getField(r, ['No.', 'No'])) || i + 1,
          month: normalizeLiveMonthLabel(
            getRawField(r, ['Month', 'Live Month', 'Integration Month']),
            integratedDate
          ),
          posType: getField(r, ['POS Type', 'Model', 'Terminal Model']),
          outletName: getField(r, ['Outlet Name', 'Outlet', 'Merchant Outlet', 'Merchant Name', 'Terminal Name']),
          address: getField(r, ['Address']),
          mid: getField(r, ['MID', 'Merchant ID']),
          tid: getField(r, ['TID', 'Terminal ID']),
          location: getField(r, ['Location', 'Province', 'City']) || 'Phnom Penh',
          serviceType: getField(r, ['Service Type']),
          merchantType: getField(r, ['Merchant Type', 'Business Type']),
          systemCompany: getField(r, ['System Company', 'System Name', 'POS System', 'Vendor']),
          status: (getField(r, ['Status']).toUpperCase() || 'LIVE') as LiveTerminal['status'],
          integratedDate,
          installerName: getField(r, [
            'Installer Name',
            'Install By',
            'Installed By',
            'Installer',
            'Technician',
          ]),
          branchCode,
          branchName,
          groupTelegram: getField(r, ['Group Telegram', 'Telegram Group', 'Telegram Group / Channel']),
          remark: getField(r, ['Remark', 'Remarks', 'Note', 'Notes']),
        };
      });
    if (parsed.length > 0) {
      liveTerminals = parsed;
      importedSheets.push(`Integration (${parsed.length})`);
    }
  }

  const vendorSheetName = findSheet(['Vendor Information', 'Vendor Matrix', 'Vendors']);
  if (vendorSheetName) {
    const raw = sheetToSmartObjects(wb.Sheets[vendorSheetName], [
      'Vendor / System Name',
      'Vendor Name',
      'System Name',
      'QD6 Support',
      'Q2Pro Support',
      'Readiness Status',
    ]);
    const parsed: VendorInfo[] = raw
      .filter(
        (r) =>
          getField(r, [
            'Vendor / System Name',
            'Vendor Name',
            'System Name',
            'POS System',
            'Vendor',
          ]) !== ''
      )
      .map((r, i) => ({
        id: `v-imp-${i + 1}`,
        vendorName: getField(r, [
          'Vendor / System Name',
          'Vendor Name',
          'System Name',
          'POS System',
          'Vendor',
        ]),
        qd6Support: getField(r, ['QD6 Support', 'QD6']) || 'Working',
        q2ProSupport: getField(r, ['Q2Pro Support', 'Q2 Pro Support', 'Q2Pro']) || 'Working',
        readinessStatus: getField(r, ['Readiness Status', 'Readiness', 'Status']) || 'Ready',
        contactPerson: getField(r, ['Contact Person', 'Contact']),
        contactNumber: getField(r, ['Contact Number', 'Phone', 'Tel']),
        terminalSupport: getField(r, ['Terminal Support', 'Supported Terminal']),
        integrationMethod: getField(r, ['Integration Method', 'Method']),
        remark: getField(r, ['Remark', 'Remarks', 'Note', 'Notes']),
      }));
    if (parsed.length > 0) {
      vendors = parsed;
      importedSheets.push(`Vendor Information (${parsed.length})`);
    }
  }

  const installerSheetName = findSheet([
    'Installer Name',
    'Installer Report',
    'Install Log',
    'Installation Log',
    'Monthly by Installer',
    'POS Installation',
    'Installation',
  ]);
  if (installerSheetName) {
    const parsedInstaller = extractInstallerReportsFromSheet(
      wb.Sheets[installerSheetName],
      masterLists.branches
    );
    if (parsedInstaller.length > 0) {
      installerReports = parsedInstaller;
      importedSheets.push(`${installerSheetName} (${parsedInstaller.length})`);
    }
  }

  const merchantPinSheetName = findSheet([
    'Merchant change PIN',
    'Merchant PIN',
    'Monthly PIN Requests',
    'PIN Change',
    'PIN Log',
  ]);
  if (merchantPinSheetName) {
    const rawPin = sheetToSmartObjects(wb.Sheets[merchantPinSheetName], [
      'Change Date',
      'Outlet Name',
      'MID',
      'TID',
      'PIN Action',
      'Handled By',
      'Branch Code',
    ]);
    const parsedPin: MerchantPinChangeRecord[] = rawPin
      .filter(
        (r) =>
          getField(r, ['Outlet Name', 'Merchant Outlet', 'Merchant Name', 'MID', 'TID']) !== ''
      )
      .map((r, i) => {
        const changeDate = normalizeExcelDate(
          getRawField(r, ['Change Date', 'Date', 'Request Date'])
        );
        const branchCode = getField(r, ['Branch Code', 'BRANCH CODE', 'Branch ID', 'Br Code']);
        let branchName = getField(r, ['Branch Name', 'BRANCHES NAME', 'Branches Name', 'Branch']);
        if (branchCode && !branchName) {
          branchName = findBranchByCode(masterLists.branches, branchCode)?.name ?? '';
        }
        return {
          id: `pin-imp-${i + 1}`,
          month: normalizeLiveMonthLabel(getRawField(r, ['Month']), changeDate),
          changeDate,
          outletName: getField(r, ['Outlet Name', 'Merchant Outlet', 'Merchant Name', 'Outlet']),
          mid: getField(r, ['MID', 'Merchant ID']),
          tid: getField(r, ['TID', 'Terminal ID']),
          posType: getField(r, ['POS Type', 'Model']),
          branchCode,
          branchName,
          handledBy: getField(r, ['Handled By', 'Install By', 'Action By']),
          pinAction: getField(r, ['PIN Action', 'Action']) || 'Change Merchant PIN',
          status: getField(r, ['Status']) || 'Completed',
          remark: getField(r, ['Remark', 'Remarks', 'Note', 'Notes']),
        };
      });
    if (parsedPin.length > 0) {
      merchantPinLogs = parsedPin;
      importedSheets.push(`${merchantPinSheetName} (${parsedPin.length})`);
    }
  }

  const onSiteSheetName = findSheet(['On-Site Action', 'On Site Action', 'OnSite Action']);
  if (onSiteSheetName) {
    const raw = sheetToSmartObjects(wb.Sheets[onSiteSheetName], [
      'Request Date',
      'Terminal Name',
      'Serial Number',
      'Issue/Request Type',
      'Action date',
      'Action By',
      'Branch Code',
    ]);
    const parsedOnSite: OnSiteActionRecord[] = raw
      .filter(
        (r) =>
          getField(r, ['Terminal Name', 'Serial Number', 'Issue/Request Type']) !== ''
      )
      .map((r, i) => {
        const actionBy = getField(r, ['Action By', 'Action by', 'Handled By']);
        let branchCode = getField(r, ['Branch Code', 'BRANCH CODE', 'Branch ID', 'Br Code']);
        let branchName = branchCode
          ? findBranchByCode(masterLists.branches, branchCode)?.name ?? ''
          : '';
        if (!branchCode && actionBy) {
          const staffMatch = resolveStaffMatch(actionBy, masterLists.installBy, true);
          if (staffMatch) {
            branchCode = staffMatch.branchCode;
            branchName = staffMatch.branchName || branchName;
          }
        }
        return {
          id: `osa-imp-${i + 1}`,
          no: Number(getField(r, ['No.', 'No'])) || i + 1,
          requestDate: normalizeExcelDate(getRawField(r, ['Request Date', 'Req Date'])),
          terminalName: getField(r, ['Terminal Name', 'Merchant Outlet', 'Merchant Name', 'Outlet Name']),
          serialNumber: getField(r, ['Serial Number', 'Serial', 'S/N']),
          location: getField(r, ['Location', 'Province', 'City']),
          issueRequestType: getField(r, ['Issue/Request Type', 'Issue Type', 'Request Type']),
          status: getField(r, ['Status']) || 'Pending',
          actionDate: normalizeExcelDate(getRawField(r, ['Action date', 'Action Date'])),
          actionBy,
          branchCode,
          branchName,
          remark: getField(r, ['Remark', 'Remarks', 'Note', 'Notes']),
        };
      });
    if (parsedOnSite.length > 0) {
      onSiteActions = parsedOnSite;
      importedSheets.push(`${onSiteSheetName} (${parsedOnSite.length})`);
    }
  }

  // Fallback for standalone/renamed workbooks uploaded via header "Import .xlsx"
  if (importedSheets.length === 0 && wb.SheetNames.length > 0) {
    for (const name of wb.SheetNames) {
      const parsedInstaller = extractInstallerReportsFromSheet(
        wb.Sheets[name],
        masterLists.branches,
        true
      );
      if (parsedInstaller.length > 0) {
        installerReports = parsedInstaller;
        importedSheets.push(`${name} (${parsedInstaller.length})`);
        break;
      }
    }
    if (importedSheets.length === 0) {
      const extracted = extractStaffNamesFromWorkbook(wb);
      if (extracted.length > 0) {
        masterLists.installBy = extracted;
        masterLists.branches = deriveBranchesFromInstallBy(extracted, masterLists.branches);
        importedSheets.push(`Install by (${extracted.length})`);
      }
    }
  }

  // Auto-merge newly imported Installer Names and Branches into Master Lists when UAT or Live sheets are imported
  if (uatSheetName || liveSheetName || installerSheetName) {
    const installerMap = new Map<string, string>();
    for (const raw of masterLists.installBy) {
      const parsed = parseInstallByEntry(raw);
      if (parsed.name) {
        installerMap.set(parsed.name.toLowerCase(), raw);
      }
    }
    const branchCodeMap = new Map<string, string>();
    for (const entry of masterLists.branches) {
      const parsed = parseBranchEntry(entry);
      if (parsed.code) {
        branchCodeMap.set(parsed.code.toLowerCase(), entry);
      }
    }

    if (uatSheetName) {
      for (const u of uatTerminals) {
        if (u.installBy?.trim()) {
          const key = u.installBy.trim().toLowerCase();
          if (!installerMap.has(key)) {
            installerMap.set(
              key,
              formatInstallByEntry({
                name: u.installBy,
                branchCode: u.branchCode,
                branchName: u.branchName,
              })
            );
          }
        }
        if (u.branchCode?.trim()) {
          const key = u.branchCode.trim().toLowerCase();
          if (!branchCodeMap.has(key)) {
            branchCodeMap.set(key, formatBranchEntry(u.branchCode, u.branchName || u.branchCode));
          }
        }
      }
    }
    if (liveSheetName) {
      for (const l of liveTerminals) {
        if (l.installerName?.trim()) {
          const key = l.installerName.trim().toLowerCase();
          if (!installerMap.has(key)) {
            installerMap.set(
              key,
              formatInstallByEntry({
                name: l.installerName,
                branchCode: l.branchCode,
                branchName: l.branchName,
              })
            );
          }
        }
        if (l.branchCode?.trim()) {
          const key = l.branchCode.trim().toLowerCase();
          if (!branchCodeMap.has(key)) {
            branchCodeMap.set(key, formatBranchEntry(l.branchCode, l.branchName || l.branchCode));
          }
        }
      }
    }
    if (installerSheetName) {
      for (const r of installerReports) {
        if (r.installBy?.trim()) {
          const key = r.installBy.trim().toLowerCase();
          if (!installerMap.has(key)) {
            installerMap.set(
              key,
              formatInstallByEntry({
                name: r.installBy,
                branchCode: r.branchCode,
                branchName: r.branchName,
              })
            );
          }
        }
        if (r.branchCode?.trim()) {
          const key = r.branchCode.trim().toLowerCase();
          if (!branchCodeMap.has(key)) {
            branchCodeMap.set(key, formatBranchEntry(r.branchCode, r.branchName || r.branchCode));
          }
        }
      }
      masterLists.zoneLead = deduplicateCleanStrings([
        ...masterLists.zoneLead,
        ...installerReports.map((r) => r.zoneLead),
      ]);
    }
    masterLists.installBy = Array.from(installerMap.values());
    masterLists.branches = Array.from(branchCodeMap.values());
  }

  return {
    nextState: {
      uatTerminals,
      liveTerminals,
      vendors,
      masterLists,
      merchantPinLogs,
      onSiteActions,
      installerReports,
      lastUpdated: new Date().toISOString(),
    },
    importedSheets,
    availableSheets: wb.SheetNames,
  };
}

function extractInstallerReportsFromSheet(
  sheet: XLSX.WorkSheet,
  branches: string[],
  requireHardwareMarker = false
): InstallerReportRecord[] {
  const raw = sheetToSmartObjects(sheet, [
    'TYPES',
    'Serial Number',
    'TID',
    'MID',
    'Merchant Outlet',
    'Merchant Name',
    'Location',
    'Status',
    'POS STAND',
    'INSTALL DATE (POS STAND)',
    'Charging Dock',
    'Sim CARD',
    'MERCHANT STATUS',
    'Install date',
    'Install by',
    'Branch Code',
    'Branch Name',
  ]);
  if (raw.length === 0) return [];

  if (requireHardwareMarker) {
    const firstKeys = Object.keys(raw[0] || {}).map((k) => normHeader(k));
    const hasMarker =
      firstKeys.some((k) => k.includes('pos stand')) ||
      firstKeys.some((k) => k.includes('charging dock')) ||
      firstKeys.some((k) => k.includes('sim card')) ||
      firstKeys.some((k) => k.includes('merchant status'));
    if (!hasMarker) return [];
  }

  const mapped = raw
    .filter(
      (r) =>
        getField(r, [
          'Merchant Outlet',
          'Merchant Name',
          'Outlet Name',
          'TID',
          'MID',
          'Serial Number',
          'Install by',
        ]) !== ''
    )
    .map((r, i) => {
      const branchCode = getField(r, ['Branch Code', 'BRANCH CODE', 'Branch ID', 'Br Code']);
      let branchName = getField(r, ['Branch Name', 'BRANCHES NAME', 'Branches Name', 'Branch']);
      if (branchCode && !branchName) {
        branchName = findBranchByCode(branches, branchCode)?.name ?? '';
      }
      const { merchantName, installType } = parseImportedMerchantName(
        getField(r, ['Merchant Outlet', 'Merchant Name', 'Outlet Name', 'Terminal Name', 'Merchant']),
        getField(r, ['Install Type', 'Install type', 'Merchant Tag'])
      );
      return {
        id: `inst-imp-${i + 1}`,
        no: Number(getField(r, ['No.', 'No'])) || i + 1,
        types: getField(r, ['TYPES', 'POS Type', 'Type', 'Terminal Type', 'Model']),
        serialNumber: getField(r, ['Serial Number', 'Serial', 'S/N']),
        tid: getField(r, ['TID', 'Terminal ID']),
        mid: getField(r, ['MID', 'Merchant ID']),
        merchantName,
        installType,
        location: getField(r, ['Location', 'Province', 'City']),
        status: getField(r, ['Status']) || 'LIVE',
        address: getField(r, ['Address']),
        posStand: getField(r, ['POS STAND', 'POS Stand']),
        posStandInstallDate: normalizeExcelDate(
          getRawField(r, ['INSTALL DATE (POS STAND)', 'Install Date (POS Stand)', 'POS Stand Date'])
        ),
        chargingDock: getField(r, ['Charging Dock', 'Dock']),
        simCard: getField(r, ['Sim CARD', 'SIM Card', 'Sim Card', 'SIM']),
        merchantStatus: normalizeMerchantStatus(
          getField(r, ['MERCHANT STATUS', 'Merchant Status'])
        ),
        installDate: normalizeExcelDate(
          getRawField(r, ['Install date', 'Install Date', 'Integrated Date', 'Installed Date'])
        ),
        installBy: getField(r, ['Install by', 'Install By', 'Installer Name', 'Installed By']),
        zoneLead: getField(r, ['Zone Lead', 'Zone lead', 'Zone Leader']),
        branchCode,
        branchName,
        remark: getField(r, ['Remark', 'Remarks', 'Note', 'Notes']),
      };
    });

  return deduplicateInstallerRecords(mapped).cleaned;
}

export async function parseInstallerReportFile(
  file: File,
  masterLists: MasterLists
): Promise<InstallerReportRecord[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const preferred = wb.SheetNames.find((name) =>
    [
      'installer name',
      'installer report',
      'install log',
      'installation log',
      'monthly by installer',
      'pos installation',
      'installation',
    ].some((candidate) => normHeader(name) === candidate)
  );
  const sheetOrder = preferred ? [preferred, ...wb.SheetNames.filter((n) => n !== preferred)] : wb.SheetNames;
  for (const name of sheetOrder) {
    const parsed = extractInstallerReportsFromSheet(wb.Sheets[name], masterLists.branches);
    if (parsed.length > 0) return parsed;
  }
  return [];
}
