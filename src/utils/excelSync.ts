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
  ZoneScheduleRecord,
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
  normalizeBatteryType,
  normalizeInstallType,
  normalizeMerchantStatus,
} from './installerHelpers';
import { calculateDaysPending, getAgingStatus, normalizeLiveMonthLabel } from './uatHelpers';
import {
  addExecutiveSummarySheet,
  addStyledDataSheet,
  createBrandedWorkbook,
  downloadStyledWorkbook,
} from './excelFormatter';

function excelSerialToIsoDate(serial: number): string {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return '';
  // Pure UTC conversion (Excel 1900 epoch with Lotus 1-2-3 leap-year offset: 1899-12-30)
  // Avoids XLSX.SSF being undefined in ESM builds of xlsx@0.18.5.
  const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
  const dt = new Date(utcMs);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeExcelDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    return excelSerialToIsoDate(val);
  }
  const str = String(val).trim();
  if (!str) return '';
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const fromSerial = excelSerialToIsoDate(Number(str));
    if (fromSerial) return fromSerial;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);

  // Handle YYYY/MM/DD or YYYY.MM.DD
  const ymd = str.match(/^(\d{4})[\/\.](\d{1,2})[\/\.](\d{1,2})$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Handle DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmy = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    // Prefer DD/MM/YYYY unless second segment > 12 (MM/DD/YYYY)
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

async function readWorkbookFromFile(file: File): Promise<XLSX.WorkBook> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.csv')) {
    // Reading CSV as UTF-8 text with raw:true preserves leading zeros on MID/TID/Branch Code
    // and keeps Unicode/Khmer merchant names intact.
    const csvText = (await file.text()).replace(/^\uFEFF/, '');
    return XLSX.read(csvText, { type: 'string', cellDates: false, raw: true });
  }
  const buf = await file.arrayBuffer();
  return XLSX.read(buf, { type: 'array', cellDates: false });
}

function normHeader(val: unknown): string {
  return String(val ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getSheetHeaderKeys(sheet: XLSX.WorkSheet, expectedHeaders: string[]): string[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });
  if (matrix.length === 0) return [];
  const expectedNorm = expectedHeaders.map((h) => normHeader(h)).filter(Boolean);
  let bestRowIdx = 0;
  let bestScore = -1;
  const scanLimit = Math.min(matrix.length, 20);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    const normalizedCells = row.map((c) => normHeader(c)).filter(Boolean);
    let score = 0;
    for (const exp of expectedNorm) {
      if (normalizedCells.some((cell) => cell === exp)) {
        score += 3;
      } else if (normalizedCells.some((cell) => cell.includes(exp))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }
  return (matrix[bestRowIdx] || []).map((c) => normHeader(c)).filter(Boolean);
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

  const expectedSet = expectedHeaders.map((h) => normHeader(h)).filter(Boolean);
  let bestRowIdx = 0;
  let bestScore = -1;

  const scanLimit = Math.min(matrix.length, 20);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    const normalizedCells = row.map((c) => normHeader(c)).filter(Boolean);
    let score = 0;
    for (const exp of expectedSet) {
      if (normalizedCells.some((cell) => cell === exp)) {
        score += 3;
      } else if (normalizedCells.some((cell) => cell.includes(exp))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }

  const headerRow = (matrix[bestRowIdx] || []).map((cell, colIdx) => {
    const cleaned = String(cell ?? '')
      .replace(/^\uFEFF/, '')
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
      const key = headerRow[c];
      const nextVal = row[c] ?? '';
      const existingVal = obj[key];
      const existingHasValue =
        existingVal !== undefined && existingVal !== null && String(existingVal).trim() !== '';
      // Avoid letting a blank duplicate column header overwrite an earlier populated column
      if (!existingHasValue) {
        obj[key] = nextVal;
      }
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
  const headers = ['Staff ID', 'Name', 'BRANCH CODE', 'BRANCHES NAME'];
  const sheetData = installByItems.map((raw) => {
    const parsed = parseInstallByEntry(raw);
    return {
      'Staff ID': parsed.staffId,
      Name: parsed.name,
      'BRANCH CODE': parsed.branchCode,
      'BRANCHES NAME': parsed.branchName,
    };
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Install by');
    XLSX.writeFile(wb, `Install_By_Staff_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Install by', {
      title: 'Staff Directory — Install By',
      subtitle: 'Master Staff & Branch Assignment List',
      headers,
      rows: sheetData,
      tabColor: 'FF005D7B',
      landscape: false,
    });
    void downloadStyledWorkbook(wb, `Install_By_Staff_${dateTag}.xlsx`);
  }
}

export function exportUatToFile(
  rows: UatTerminal[],
  format: 'xlsx' | 'csv',
  installByList?: string[]
) {
  const headers = [
    'No.',
    'Serial Number',
    'MID',
    'Terminal Type',
    'Terminal Name',
    'System Name',
    'POS Test Status',
    'POS Type',
    'Testing Reason',
    'Integration Method',
    'Install Date',
    'Return Date',
    'Staff ID',
    'Install By',
    'BRANCH CODE',
    'BRANCHES NAME',
    'Telegram Group / Channel',
    'Remarks',
    'Days Pending',
    'Aging Status',
  ];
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'POS UAT');
    XLSX.writeFile(wb, `POS_UAT_Export_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'POS UAT', {
      title: 'POS UAT Tracker',
      subtitle: 'Terminal Testing, Assignment & Aging Log',
      headers,
      rows: sheetData,
      tabColor: 'FF00A3C7',
      statusColumns: ['POS Test Status', 'Aging Status'],
    });
    void downloadStyledWorkbook(wb, `POS_UAT_Export_${dateTag}.xlsx`);
  }
}

export function exportLiveToFile(
  rows: LiveTerminal[],
  format: 'xlsx' | 'csv',
  installByList?: string[]
) {
  const headers = [
    'No.',
    'Month',
    'POS Type',
    'Outlet Name',
    'Address',
    'MID',
    'TID',
    'Location',
    'Service Type',
    'Merchant Type',
    'System Company',
    'Status',
    'Integrated Date',
    'Staff ID',
    'Install By',
    'BRANCH CODE',
    'BRANCHES NAME',
    'Group Telegram',
    'Remark',
  ];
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Integration');
    XLSX.writeFile(wb, `Live_Terminals_Export_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Integration', {
      title: 'Integrations Live Terminals',
      subtitle: 'Production Merchant POS Deployment Registry',
      headers,
      rows: sheetData,
      tabColor: 'FF137333',
      statusColumns: ['Status'],
    });
    void downloadStyledWorkbook(wb, `Live_Terminals_Export_${dateTag}.xlsx`);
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
  const headers = [
    'No.',
    'Month',
    'Live Added',
    'LIVE',
    'PENDING',
    'INACTIVE',
    'UAT Issued',
    'UAT Returned',
    'Top POS Type',
    'Top System Company',
    'Top Location',
  ];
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly Report');
    XLSX.writeFile(wb, `Monthly_POS_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Monthly Report', {
      title: 'Monthly POS Summary Report',
      subtitle: 'Live Activations & UAT Activity by Month',
      headers,
      rows: sheetData,
      tabColor: 'FF005D7B',
      includeTotalsRow: true,
      totalsLabel: 'Total',
    });
    void downloadStyledWorkbook(wb, `Monthly_POS_Report_${dateTag}.xlsx`);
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
  const headers = [
    'No.',
    'Period',
    'Staff ID',
    'Installer Name',
    'Branch',
    'Live Total',
    'LIVE',
    'PENDING',
    'INACTIVE',
    'UAT Issued',
    'UAT Returned',
    'Top POS Model',
  ];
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly Installer');
    XLSX.writeFile(wb, `Monthly_Installer_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Monthly Installer', {
      title: 'Monthly Installer Performance',
      subtitle: `Period: ${periodLabel}`,
      headers,
      rows: sheetData,
      tabColor: 'FF005D7B',
      includeTotalsRow: true,
      totalsLabel: 'Total',
    });
    void downloadStyledWorkbook(wb, `Monthly_Installer_Report_${dateTag}.xlsx`);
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

function parseImportedPosType(
  rawType: string,
  rawBatteryType: string
): { types: string; batteryType: 'Non-Battery' | '' } {
  const trimmed = (rawType || '').trim();
  const explicitBattery = normalizeBatteryType(rawBatteryType);
  const match = trimmed.match(/^(.*?)\s*\((Non[\s-]?Battery|No Battery)\)\s*$/i);
  if (match) {
    return {
      types: match[1].trim(),
      batteryType: explicitBattery || 'Non-Battery',
    };
  }
  return {
    types: trimmed,
    batteryType: explicitBattery,
  };
}

export function exportInstallerReportTableToFile(
  rows: InstallerReportRecord[],
  format: 'xlsx' | 'csv'
) {
  const headers = [
    'No.',
    'TYPES',
    'Battery Type',
    'Serial Number',
    'TID',
    'MID',
    'Merchant Outlet',
    'Install Type',
    'Location',
    'Status',
    'Address',
    'POS STAND',
    'INSTALL DATE (POS STAND)',
    'Charging Dock',
    'Sim CARD',
    'MERCHANT STATUS',
    'Install date',
    'Install by',
    'Zone Lead',
    'Branch Code',
    'Branch Name',
    'Remark',
  ];
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    TYPES: r.types,
    'Battery Type': normalizeBatteryType(r.batteryType),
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Installer Name');
    XLSX.writeFile(wb, `Installer_Name_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Installer Name', {
      title: 'Installation Log Report',
      subtitle: 'Terminal, Accessories & Merchant Deployment Log',
      headers,
      rows: sheetData,
      tabColor: 'FF005D7B',
      statusColumns: ['Battery Type', 'Install Type', 'Status', 'MERCHANT STATUS'],
    });
    void downloadStyledWorkbook(wb, `Installer_Name_Report_${dateTag}.xlsx`);
  }
}

export function exportMerchantPinToFile(
  rows: MerchantPinChangeRecord[],
  format: 'xlsx' | 'csv',
  installByList?: string[]
) {
  const headers = [
    'No.',
    'Month',
    'Change Date',
    'Outlet Name',
    'MID',
    'TID',
    'POS Type',
    'PIN Action',
    'Status',
    'Staff ID',
    'Handled By',
    'BRANCH CODE',
    'BRANCHES NAME',
    'Remark',
  ];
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Merchant PIN Change');
    XLSX.writeFile(wb, `Merchant_PIN_Change_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Merchant PIN Change', {
      title: 'Merchant PIN Change Log',
      subtitle: 'PIN Reset & Change Requests History',
      headers,
      rows: sheetData,
      tabColor: 'FF0369A1',
      statusColumns: ['PIN Action', 'Status'],
    });
    void downloadStyledWorkbook(wb, `Merchant_PIN_Change_${dateTag}.xlsx`);
  }
}

export function exportOnSiteActionsToFile(
  rows: OnSiteActionRecord[],
  format: 'xlsx' | 'csv'
) {
  const headers = [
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'On-Site Action');
    XLSX.writeFile(wb, `On_Site_Action_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'On-Site Action', {
      title: 'On-Site Action Log',
      subtitle: 'Field Support & Terminal Service Requests',
      headers,
      rows: sheetData,
      tabColor: 'FFB45309',
      statusColumns: ['Status'],
    });
    void downloadStyledWorkbook(wb, `On_Site_Action_${dateTag}.xlsx`);
  }
}

export function exportZoneSchedulesToFile(
  rows: ZoneScheduleRecord[],
  format: 'xlsx' | 'csv'
) {
  const headers = [
    'No.',
    'Schedule Date',
    'TID',
    'MID',
    'Merchant Outlet',
    'Location',
    'Address',
    'Zone Lead',
    'Branch Code',
    'Branch Name',
    'Action Date',
    'Project Name',
    'Status',
    'Remark',
  ];
  const sheetData = rows.map((r, idx) => ({
    'No.': idx + 1,
    'Schedule Date': r.scheduleDate ?? '',
    TID: r.tid ?? '',
    MID: r.mid ?? '',
    'Merchant Outlet': r.merchantOutlet ?? '',
    Location: r.location ?? '',
    Address: r.address ?? '',
    'Zone Lead': r.zoneLead ?? '',
    'Branch Code': r.branchCode ?? '',
    'Branch Name': r.branchName ?? '',
    'Action Date': r.actionDate ?? '',
    'Project Name': r.projectName || r.zoneName || '',
    Status: r.status ?? 'Scheduled',
    Remark: r.remark ?? '',
  }));

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const ws =
      sheetData.length > 0
        ? XLSX.utils.json_to_sheet(sheetData, { header: headers })
        : XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Project Schedule');
    XLSX.writeFile(wb, `Project_Schedule_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'Project Schedule', {
      title: 'Project Schedule',
      subtitle: 'POS Installation Schedule & Zone Lead Plan',
      headers,
      rows: sheetData,
      tabColor: 'FF00A3C7',
      statusColumns: ['Status'],
    });
    void downloadStyledWorkbook(wb, `Project_Schedule_${dateTag}.xlsx`);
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
  const modelHeaders = [
    'No.',
    'POS Model',
    'Live Total',
    'LIVE',
    'PENDING',
    'INACTIVE',
    'UAT Testing',
    'UAT Returned',
    'UAT > 1 Year',
    'Total Fleet',
  ];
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

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const wb = XLSX.utils.book_new();
    const modelWs =
      modelSheetData.length > 0
        ? XLSX.utils.json_to_sheet(modelSheetData, { header: modelHeaders })
        : XLSX.utils.aoa_to_sheet([modelHeaders]);
    XLSX.utils.book_append_sheet(wb, modelWs, 'By POS Model');
    XLSX.writeFile(wb, `Terminal_Report_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    const branchHeaders = [
      'No.',
      'BRANCH CODE',
      'BRANCHES NAME',
      'Live Terminals',
      'UAT Testing',
      'UAT Returned',
      'Total Handled',
    ];
    const branchSheetData = branchRows.map((b, idx) => ({
      'No.': idx + 1,
      'BRANCH CODE': b.branchCode,
      'BRANCHES NAME': b.branchName,
      'Live Terminals': b.liveTotal,
      'UAT Testing': b.uatIssued,
      'UAT Returned': b.uatReturned,
      'Total Handled': b.totalHandled,
    }));

    const wb = createBrandedWorkbook();
    addStyledDataSheet(wb, 'By POS Model', {
      title: 'Terminal Fleet Report — By POS Model',
      subtitle: 'Live & UAT Fleet Distribution by Hardware Model',
      headers: modelHeaders,
      rows: modelSheetData,
      tabColor: 'FF005D7B',
      includeTotalsRow: true,
      totalsLabel: 'Total',
    });
    addStyledDataSheet(wb, 'By Branch', {
      title: 'Terminal Fleet Report — By Branch',
      subtitle: 'Live & UAT Distribution Across Branches',
      headers: branchHeaders,
      rows: branchSheetData,
      tabColor: 'FF00A3C7',
      includeTotalsRow: true,
      totalsLabel: 'Total',
    });
    void downloadStyledWorkbook(wb, `Terminal_Report_${dateTag}.xlsx`);
  }
}

export function exportFullWorkbook(state: PosWorkspaceState) {
  const wb = createBrandedWorkbook();
  const installByList = state.masterLists.installBy;

  const uatHeaders = [
    'No.',
    'Serial Number',
    'MID',
    'Terminal Type',
    'Terminal Name',
    'System Name',
    'POS Test Status',
    'POS Type',
    'Testing Reason',
    'Integration Method',
    'Install Date',
    'Return Date',
    'Staff ID',
    'Install By',
    'BRANCH CODE',
    'BRANCHES NAME',
    'Telegram Group / Channel',
    'Remarks',
    'Days Pending',
    'Aging Status',
  ];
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

  const liveHeaders = [
    'No.',
    'Month',
    'POS Type',
    'Outlet Name',
    'Address',
    'MID',
    'TID',
    'Location',
    'Service Type',
    'Merchant Type',
    'System Company',
    'Status',
    'Integrated Date',
    'Staff ID',
    'Install By',
    'BRANCH CODE',
    'BRANCHES NAME',
    'Group Telegram',
    'Remark',
  ];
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

  const installerHeaders = [
    'No.',
    'TYPES',
    'Battery Type',
    'Serial Number',
    'TID',
    'MID',
    'Merchant Outlet',
    'Install Type',
    'Location',
    'Status',
    'Address',
    'POS STAND',
    'INSTALL DATE (POS STAND)',
    'Charging Dock',
    'Sim CARD',
    'MERCHANT STATUS',
    'Install date',
    'Install by',
    'Zone Lead',
    'Branch Code',
    'Branch Name',
    'Remark',
  ];
  const installerRows = (state.installerReports ?? []).map((r, idx) => ({
    'No.': idx + 1,
    TYPES: r.types,
    'Battery Type': normalizeBatteryType(r.batteryType),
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

  const projectScheduleHeaders = [
    'No.',
    'Schedule Date',
    'TID',
    'MID',
    'Merchant Outlet',
    'Location',
    'Address',
    'Zone Lead',
    'Branch Code',
    'Branch Name',
    'Action Date',
    'Project Name',
    'Status',
    'Remark',
  ];
  const projectScheduleRows = (state.zoneSchedules ?? []).map((r, idx) => ({
    'No.': idx + 1,
    'Schedule Date': r.scheduleDate ?? '',
    TID: r.tid ?? '',
    MID: r.mid ?? '',
    'Merchant Outlet': r.merchantOutlet ?? '',
    Location: r.location ?? '',
    Address: r.address ?? '',
    'Zone Lead': r.zoneLead ?? '',
    'Branch Code': r.branchCode ?? '',
    'Branch Name': r.branchName ?? '',
    'Action Date': r.actionDate ?? '',
    'Project Name': r.projectName || r.zoneName || '',
    Status: r.status ?? 'Scheduled',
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

  const pinHeaders = [
    'No.',
    'Month',
    'Change Date',
    'Outlet Name',
    'MID',
    'TID',
    'POS Type',
    'PIN Action',
    'Status',
    'Staff ID',
    'Handled By',
    'BRANCH CODE',
    'BRANCHES NAME',
    'Remark',
  ];
  const pinRows = (state.merchantPinLogs ?? []).map((r, idx) => ({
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

  const vendorHeaders = [
    'Vendor / System Name',
    'QD6 Support',
    'Q2Pro Support',
    'Readiness Status',
    'Contact Person',
    'Contact Number',
    'Terminal Support',
    'Integration Method',
    'Remark',
  ];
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

  const installByHeaders = ['Staff ID', 'Name', 'BRANCH CODE', 'BRANCHES NAME'];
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
  const listHeaders = [
    'System Team',
    'Install By',
    'Zone Lead',
    'POS Test Status',
    'Integration Method',
    'Merchant Type',
    'POS Type',
    'Live Status',
    'Branches',
  ];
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

  // Compute summary stats for cached formula display values
  const liveActive = liveRows.filter((r) => String(r.Status).trim().toUpperCase() === 'LIVE').length;
  const livePending = liveRows.filter((r) => String(r.Status).trim().toUpperCase() === 'PENDING').length;
  const liveInactive = liveRows.filter((r) => String(r.Status).trim().toUpperCase() === 'INACTIVE').length;

  const schedScheduled = projectScheduleRows.filter((r) => String(r.Status).trim().toLowerCase() === 'scheduled').length;
  const schedProgress = projectScheduleRows.filter((r) => String(r.Status).trim().toLowerCase() === 'in progress').length;
  const schedCompleted = projectScheduleRows.filter((r) => String(r.Status).trim().toLowerCase() === 'completed').length;
  const schedHold = projectScheduleRows.filter((r) => String(r.Status).trim().toLowerCase() === 'on hold').length;

  const instNew = installerRows.filter((r) => normalizeMerchantStatus(r['MERCHANT STATUS']).toUpperCase() === 'NEW').length;
  const instReplace = installerRows.filter((r) => normalizeMerchantStatus(r['MERCHANT STATUS']).toUpperCase() === 'REPLACE').length;
  const instHold = installerRows.filter((r) => normalizeMerchantStatus(r['MERCHANT STATUS']).toUpperCase() === 'HOLD').length;
  const instNonBattery = installerRows.filter((r) => r['Battery Type'] === 'Non-Battery').length;

  const sheetDirectory: Array<{ name: string; description: string; rowCount: number; tabColor: string }> = [
    { name: 'POS UAT', description: 'UAT terminal testing tracker & aging status', rowCount: uatRows.length, tabColor: 'FF00A3C7' },
    { name: 'Integration', description: 'Live production POS terminals registry', rowCount: liveRows.length, tabColor: 'FF137333' },
    ...(installerRows.length > 0
      ? [{ name: 'Installer Name', description: 'Installation log, accessories & merchant status', rowCount: installerRows.length, tabColor: 'FF005D7B' }]
      : []),
    { name: 'Project Schedule', description: 'Upcoming POS installation schedule & zone plan', rowCount: projectScheduleRows.length, tabColor: 'FF00A3C7' },
    { name: 'On-Site Action', description: 'On-site field support & terminal requests', rowCount: onSiteRows.length, tabColor: 'FFB45309' },
    ...(pinRows.length > 0
      ? [{ name: 'Merchant PIN Change', description: 'Merchant PIN reset & change log', rowCount: pinRows.length, tabColor: 'FF0369A1' }]
      : []),
    { name: 'Vendor Information', description: 'POS vendor readiness & device support matrix', rowCount: vendorRows.length, tabColor: 'FF475569' },
    { name: 'Install by', description: 'Master staff directory with branch codes', rowCount: installByRows.length, tabColor: 'FF005D7B' },
    { name: 'List', description: 'Dropdown master reference values', rowCount: listRows.length, tabColor: 'FF64748B' },
  ];

  // 1. Branded Executive Summary Dashboard (First Tab)
  addExecutiveSummarySheet(wb, {
    title: 'POS Integration & UAT Operations Report',
    sheets: sheetDirectory,
    kpiCards: [
      {
        label: 'POS UAT Terminals',
        formula: "COUNTA('POS UAT'!B5:B10000)",
        value: uatRows.length,
        hint: 'Active & returned testing units',
      },
      {
        label: 'Integrations Live',
        formula: "COUNTA('Integration'!D5:D10000)",
        value: liveRows.length,
        hint: `${liveActive.toLocaleString()} LIVE · ${livePending.toLocaleString()} PENDING`,
      },
      {
        label: 'Installation Log',
        formula: installerRows.length > 0 ? "COUNTA('Installer Name'!G5:G10000)" : undefined,
        value: installerRows.length,
        hint:
          installerRows.length > 0
            ? `${instNew} NEW · ${instReplace} REPLACE · ${instHold} HOLD · ${instNonBattery} Non-Battery`
            : 'No records logged yet',
      },
      {
        label: 'Project Schedule',
        formula: "COUNTA('Project Schedule'!E5:E10000)",
        value: projectScheduleRows.length,
        hint: `${schedCompleted} completed · ${schedScheduled} scheduled`,
      },
      {
        label: 'On-Site Actions',
        formula: "COUNTA('On-Site Action'!C5:C10000)",
        value: onSiteRows.length,
        hint: 'Field service & support requests',
      },
      {
        label: 'Vendors & Staff',
        formula: "COUNTA('Vendor Information'!A5:A10000)",
        value: vendorRows.length,
        hint: `${installByRows.length} staff in directory`,
      },
    ],
    breakdowns: [
      {
        heading: 'Integrations Live Status',
        rows: [
          { label: 'LIVE', formula: `COUNTIF('Integration'!L5:L10000,"LIVE")`, value: liveActive, tone: 'green' },
          { label: 'PENDING', formula: `COUNTIF('Integration'!L5:L10000,"PENDING")`, value: livePending, tone: 'orange' },
          { label: 'INACTIVE', formula: `COUNTIF('Integration'!L5:L10000,"INACTIVE")`, value: liveInactive, tone: 'red' },
        ],
      },
      {
        heading: 'Project Schedule Status',
        rows: [
          { label: 'Scheduled', formula: `COUNTIF('Project Schedule'!M5:M10000,"Scheduled")`, value: schedScheduled, tone: 'blue' },
          { label: 'In Progress', formula: `COUNTIF('Project Schedule'!M5:M10000,"In Progress")`, value: schedProgress, tone: 'orange' },
          { label: 'Completed', formula: `COUNTIF('Project Schedule'!M5:M10000,"Completed")`, value: schedCompleted, tone: 'green' },
          { label: 'On Hold', formula: `COUNTIF('Project Schedule'!M5:M10000,"On Hold")`, value: schedHold, tone: 'red' },
        ],
      },
      {
        heading: 'Installation Log Status',
        rows: [
          { label: 'NEW', formula: installerRows.length > 0 ? `COUNTIF('Installer Name'!P5:P10000,"NEW")` : undefined, value: instNew, tone: 'green' },
          { label: 'REPLACE', formula: installerRows.length > 0 ? `COUNTIF('Installer Name'!P5:P10000,"REPLACE")` : undefined, value: instReplace, tone: 'orange' },
          { label: 'HOLD', formula: installerRows.length > 0 ? `COUNTIF('Installer Name'!P5:P10000,"HOLD")` : undefined, value: instHold, tone: 'red' },
          { label: 'Non-Battery', formula: installerRows.length > 0 ? `COUNTIF('Installer Name'!C5:C10000,"Non-Battery")` : undefined, value: instNonBattery, tone: 'orange' },
        ],
      },
    ],
  });

  // 2. Styled Data Tabs
  addStyledDataSheet(wb, 'POS UAT', {
    title: 'POS UAT Tracker',
    subtitle: 'Terminal Testing, Assignment & Aging Log',
    headers: uatHeaders,
    rows: uatRows,
    tabColor: 'FF00A3C7',
    statusColumns: ['POS Test Status', 'Aging Status'],
  });
  addStyledDataSheet(wb, 'Integration', {
    title: 'Integrations Live Terminals',
    subtitle: 'Production Merchant POS Deployment Registry',
    headers: liveHeaders,
    rows: liveRows,
    tabColor: 'FF137333',
    statusColumns: ['Status'],
  });
  if (installerRows.length > 0) {
    addStyledDataSheet(wb, 'Installer Name', {
      title: 'Installation Log Report',
      subtitle: 'Terminal, Accessories & Merchant Deployment Log',
      headers: installerHeaders,
      rows: installerRows,
      tabColor: 'FF005D7B',
      statusColumns: ['Battery Type', 'Install Type', 'Status', 'MERCHANT STATUS'],
    });
  }
  addStyledDataSheet(wb, 'Project Schedule', {
    title: 'Project Schedule',
    subtitle: 'POS Installation Schedule & Zone Lead Plan',
    headers: projectScheduleHeaders,
    rows: projectScheduleRows,
    tabColor: 'FF00A3C7',
    statusColumns: ['Status'],
  });
  addStyledDataSheet(wb, 'On-Site Action', {
    title: 'On-Site Action Log',
    subtitle: 'Field Support & Terminal Service Requests',
    headers: onSiteHeaders,
    rows: onSiteRows,
    tabColor: 'FFB45309',
    statusColumns: ['Status'],
  });
  if (pinRows.length > 0) {
    addStyledDataSheet(wb, 'Merchant PIN Change', {
      title: 'Merchant PIN Change Log',
      subtitle: 'PIN Reset & Change Requests History',
      headers: pinHeaders,
      rows: pinRows,
      tabColor: 'FF0369A1',
      statusColumns: ['PIN Action', 'Status'],
    });
  }
  addStyledDataSheet(wb, 'Vendor Information', {
    title: 'Vendor Information & Support Matrix',
    subtitle: 'Terminal Readiness & Integration Contacts',
    headers: vendorHeaders,
    rows: vendorRows,
    tabColor: 'FF475569',
    statusColumns: ['QD6 Support', 'Q2Pro Support', 'Readiness Status'],
  });
  addStyledDataSheet(wb, 'Install by', {
    title: 'Staff Directory — Install By',
    subtitle: 'Master Staff & Branch Assignment List',
    headers: installByHeaders,
    rows: installByRows,
    tabColor: 'FF005D7B',
    landscape: false,
  });
  addStyledDataSheet(wb, 'List', {
    title: 'Master Reference Lists',
    subtitle: 'Dropdown Values for Workspace Forms',
    headers: listHeaders,
    rows: listRows,
    tabColor: 'FF64748B',
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  void downloadStyledWorkbook(wb, `POS_Integration_UAT_Report_${dateTag}.xlsx`);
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
  const wb = await readWorkbookFromFile(file);
  return extractStaffNamesFromWorkbook(wb);
}

const DETECTION_HEADERS = [
  'no',
  'serial number',
  'serial',
  's/n',
  'tid',
  'terminal id',
  'mid',
  'merchant id',
  'terminal name',
  'outlet name',
  'merchant outlet',
  'merchant name',
  'system name',
  'system company',
  'pos test status',
  'testing reason',
  'integration method',
  'integrated date',
  'service type',
  'merchant type',
  'pos stand',
  'charging dock',
  'sim card',
  'merchant status',
  'zone lead',
  'install date',
  'install by',
  'installer name',
  'change date',
  'pin action',
  'handled by',
  'request date',
  'issue/request type',
  'action date',
  'action by',
  'vendor / system name',
  'qd6 support',
  'q2pro support',
  'readiness status',
];

function parseUatSheetRows(sheet: XLSX.WorkSheet, branches: string[]): UatTerminal[] {
  const raw = sheetToSmartObjects(sheet, [
    'Serial Number',
    'Terminal Name',
    'MID',
    'Install Date',
    'System Name',
    'Install By',
    'Branch Code',
  ]);
  return raw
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
        branchName = findBranchByCode(branches, branchCode)?.name ?? '';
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
}

function parseLiveSheetRows(sheet: XLSX.WorkSheet, branches: string[]): LiveTerminal[] {
  const raw = sheetToSmartObjects(sheet, [
    'TID',
    'Outlet Name',
    'MID',
    'System Company',
    'Integrated Date',
    'Location',
    'Installer Name',
    'Branch Code',
  ]);
  return raw
    .filter(
      (r) =>
        getField(r, [
          'TID',
          'Terminal ID',
          'Outlet Name',
          'Merchant Outlet',
          'Merchant Name',
          'Outlet',
          'MID',
          'Merchant ID',
        ]) !== ''
    )
    .map((r, i) => {
      const integratedDate = normalizeExcelDate(
        getRawField(r, ['Integrated Date', 'Integration Date', 'Live Date', 'Date'])
      );
      const branchCode = getField(r, ['Branch Code', 'Branch ID', 'Br Code', 'Branch No']);
      let branchName = getField(r, ['Branch Name', 'Branches Name', 'Branch', 'Office Name']);
      if (branchCode && !branchName) {
        branchName = findBranchByCode(branches, branchCode)?.name ?? '';
      }
      return {
        id: `live-imp-${i + 1}`,
        no: Number(getField(r, ['No.', 'No'])) || i + 1,
        month: normalizeLiveMonthLabel(
          getRawField(r, ['Month', 'Live Month', 'Integration Month']),
          integratedDate
        ),
        posType: getField(r, ['POS Type', 'Model', 'Terminal Model']),
        outletName: getField(r, [
          'Outlet Name',
          'Outlet',
          'Merchant Outlet',
          'Merchant Name',
          'Terminal Name',
        ]),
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
}

function parseVendorSheetRows(sheet: XLSX.WorkSheet): VendorInfo[] {
  const raw = sheetToSmartObjects(sheet, [
    'Vendor / System Name',
    'Vendor Name',
    'System Name',
    'QD6 Support',
    'Q2Pro Support',
    'Readiness Status',
  ]);
  return raw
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
}

function parseMerchantPinSheetRows(
  sheet: XLSX.WorkSheet,
  branches: string[]
): MerchantPinChangeRecord[] {
  const rawPin = sheetToSmartObjects(sheet, [
    'Change Date',
    'Outlet Name',
    'MID',
    'TID',
    'PIN Action',
    'Handled By',
    'Branch Code',
  ]);
  return rawPin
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
        branchName = findBranchByCode(branches, branchCode)?.name ?? '';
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
}

function parseOnSiteSheetRows(
  sheet: XLSX.WorkSheet,
  masterLists: MasterLists
): OnSiteActionRecord[] {
  const raw = sheetToSmartObjects(sheet, [
    'Request Date',
    'Terminal Name',
    'Serial Number',
    'Issue/Request Type',
    'Action date',
    'Action By',
    'Branch Code',
  ]);
  return raw
    .filter(
      (r) => getField(r, ['Terminal Name', 'Serial Number', 'Issue/Request Type']) !== ''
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
        terminalName: getField(r, [
          'Terminal Name',
          'Merchant Outlet',
          'Merchant Name',
          'Outlet Name',
        ]),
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
}

function classifySheetByHeaders(
  sheet: XLSX.WorkSheet
): 'installer' | 'uat' | 'live' | 'vendor' | 'pin' | 'onsite' | 'staff' | null {
  const keys = getSheetHeaderKeys(sheet, DETECTION_HEADERS);
  if (keys.length === 0) return null;
  const has = (terms: string[]) =>
    terms.some((term) => keys.some((k) => k === term || k.includes(term)));

  if (has(['qd6 support', 'q2pro support', 'readiness status', 'vendor / system name'])) {
    return 'vendor';
  }
  if (has(['pin action', 'handled by']) || (has(['change date']) && has(['outlet', 'mid', 'tid']))) {
    return 'pin';
  }
  if (has(['issue/request type', 'request type', 'action by']) || (has(['request date']) && has(['action date']))) {
    return 'onsite';
  }
  const hasHardware = has(['pos stand', 'charging dock', 'sim card', 'merchant status', 'zone lead']);
  const hasTid = keys.some((k) => k === 'tid' || k === 'terminal id');
  const hasSerial = keys.some((k) => k === 'serial number' || k === 'serial' || k === 's/n');
  const hasMid = keys.some((k) => k === 'mid' || k === 'merchant id');

  if (hasHardware || (hasTid && hasSerial)) {
    return 'installer';
  }
  if (hasTid && has(['outlet name', 'integrated date', 'integration date', 'service type', 'system company', 'merchant type'])) {
    return 'live';
  }
  if (hasSerial && has(['terminal name', 'pos test status', 'testing reason', 'return date', 'integration method', 'system name'])) {
    return 'uat';
  }
  if (hasTid && (hasMid || has(['merchant name', 'merchant outlet']))) {
    return 'live';
  }
  if (hasSerial && (hasMid || has(['terminal name', 'merchant name', 'merchant outlet']))) {
    return 'uat';
  }

  // Only treat as staff list when it clearly has a recognized staff header and no terminal columns
  const looksLikeTerminalTable = hasTid || hasMid || hasSerial || has(['merchant', 'outlet', 'terminal', 'vendor', 'system company']);
  const hasExplicitStaffHeader =
    keys.some((k) => EXACT_STAFF_HEADERS.has(k)) ||
    (keys.includes('first name') && keys.includes('last name'));
  if (!looksLikeTerminalTable && hasExplicitStaffHeader) {
    return 'staff';
  }
  return null;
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

  const wb = await readWorkbookFromFile(file);
  const importedSheets: string[] = [];
  const claimedSheets = new Set<string>();

  let uatTerminals = fallback.uatTerminals;
  let liveTerminals = fallback.liveTerminals;
  let vendors = fallback.vendors;
  let installerReports = fallback.installerReports ?? [];
  let onSiteActions = fallback.onSiteActions ?? [];
  let merchantPinLogs = fallback.merchantPinLogs ?? [];
  let importedUat = false;
  let importedLive = false;
  let importedInstaller = false;
  const masterLists: MasterLists = {
    ...fallback.masterLists,
    branches: [...(fallback.masterLists.branches ?? [])],
  };

  const findSheet = (
    candidates: string[],
    fuzzyKeywords: string[] = [],
    excludeKeywords: string[] = []
  ) => {
    const unclaimed = wb.SheetNames.filter((n) => !claimedSheets.has(n));
    const exact = unclaimed.find((n) =>
      candidates.some((c) => normHeader(n) === normHeader(c))
    );
    if (exact) return exact;
    if (fuzzyKeywords.length === 0) return undefined;
    return unclaimed.find((n) => {
      const norm = normHeader(n);
      if (excludeKeywords.some((ex) => norm.includes(ex))) return false;
      return fuzzyKeywords.some((kw) => norm.includes(kw));
    });
  };

  // Parse Master Lists first so branch auto-fill works when parsing POS UAT & Integration
  const listSheetName = findSheet(['List', 'Master Lists', 'Lists'], ['master list']);
  if (listSheetName) {
    claimedSheets.add(listSheetName);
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

  // Standalone Staff / Install by sheet support (exact match only so Installer Log tabs don't collide)
  const staffSheetName = findSheet(
    [
      'Install by',
      'Staff',
      'Staff List',
      'Installers',
      'Installer List',
      'Employees',
      'Team',
    ],
    ['staff list', 'employee list', 'installer list'],
    ['report', 'log', 'monthly', 'installation', 'name']
  );
  if (staffSheetName) {
    const staffNames = extractStaffNamesFromSheet(wb.Sheets[staffSheetName]);
    if (staffNames.length > 0) {
      claimedSheets.add(staffSheetName);
      masterLists.installBy = staffNames;
      masterLists.branches = deriveBranchesFromInstallBy(staffNames, masterLists.branches);
      importedSheets.push(`${staffSheetName} (${staffNames.length} staff)`);
    }
  }

  const uatSheetName = findSheet(
    ['POS UAT', 'UAT', 'UAT Tracker'],
    ['pos uat', 'uat tracker', 'uat'],
    ['summary', 'report monthly', 'monthly']
  );
  if (uatSheetName) {
    const parsed = parseUatSheetRows(wb.Sheets[uatSheetName], masterLists.branches);
    if (parsed.length > 0) {
      claimedSheets.add(uatSheetName);
      uatTerminals = parsed;
      importedUat = true;
      importedSheets.push(`POS UAT (${parsed.length})`);
    }
  }

  const liveSheetName = findSheet(
    ['Integration', 'Integrations Live', 'Live Terminals', 'Live'],
    ['integration', 'live terminal', 'integrations'],
    ['uat', 'summary', 'monthly']
  );
  if (liveSheetName) {
    const parsed = parseLiveSheetRows(wb.Sheets[liveSheetName], masterLists.branches);
    if (parsed.length > 0) {
      claimedSheets.add(liveSheetName);
      liveTerminals = parsed;
      importedLive = true;
      importedSheets.push(`Integration (${parsed.length})`);
    }
  }

  const vendorSheetName = findSheet(
    ['Vendor Information', 'Vendor Matrix', 'Vendors'],
    ['vendor']
  );
  if (vendorSheetName) {
    const parsed = parseVendorSheetRows(wb.Sheets[vendorSheetName]);
    if (parsed.length > 0) {
      claimedSheets.add(vendorSheetName);
      vendors = parsed;
      importedSheets.push(`Vendor Information (${parsed.length})`);
    }
  }

  const installerSheetName = findSheet(
    [
      'Installer Name',
      'Installer Report',
      'Install Log',
      'Installation Log',
      'Monthly by Installer',
      'POS Installation',
      'Installation',
    ],
    ['installation log', 'installer report', 'installer name', 'install log', 'install report', 'monthly by installer', 'pos installation']
  );
  if (installerSheetName) {
    const parsedInstaller = extractInstallerReportsFromSheet(
      wb.Sheets[installerSheetName],
      masterLists.branches
    );
    if (parsedInstaller.length > 0) {
      claimedSheets.add(installerSheetName);
      installerReports = parsedInstaller;
      importedInstaller = true;
      importedSheets.push(`${installerSheetName} (${parsedInstaller.length})`);
    }
  }

  const merchantPinSheetName = findSheet(
    [
      'Merchant change PIN',
      'Merchant PIN Change',
      'Merchant PIN',
      'Monthly PIN Requests',
      'PIN Change',
      'PIN Log',
    ],
    ['pin change', 'merchant pin', 'pin request', 'pin log']
  );
  if (merchantPinSheetName) {
    const parsedPin = parseMerchantPinSheetRows(wb.Sheets[merchantPinSheetName], masterLists.branches);
    if (parsedPin.length > 0) {
      claimedSheets.add(merchantPinSheetName);
      merchantPinLogs = parsedPin;
      importedSheets.push(`${merchantPinSheetName} (${parsedPin.length})`);
    }
  }

  const onSiteSheetName = findSheet(
    ['On-Site Action', 'On Site Action', 'OnSite Action', 'On-Site Actions'],
    ['on-site', 'on site', 'onsite']
  );
  if (onSiteSheetName) {
    const parsedOnSite = parseOnSiteSheetRows(wb.Sheets[onSiteSheetName], masterLists);
    if (parsedOnSite.length > 0) {
      claimedSheets.add(onSiteSheetName);
      onSiteActions = parsedOnSite;
      importedSheets.push(`${onSiteSheetName} (${parsedOnSite.length})`);
    }
  }

  // Fallback for CSV files ("Sheet1") or renamed workbooks: classify sheets strictly by their headers
  if (importedSheets.length === 0 && wb.SheetNames.length > 0) {
    for (const name of wb.SheetNames) {
      const sheet = wb.Sheets[name];
      const kind = classifySheetByHeaders(sheet);
      if (kind === 'installer') {
        const parsed = extractInstallerReportsFromSheet(sheet, masterLists.branches);
        if (parsed.length > 0) {
          installerReports = parsed;
          importedInstaller = true;
          importedSheets.push(`${name} → Installation Log (${parsed.length})`);
          continue;
        }
      } else if (kind === 'uat') {
        const parsed = parseUatSheetRows(sheet, masterLists.branches);
        if (parsed.length > 0) {
          uatTerminals = parsed;
          importedUat = true;
          importedSheets.push(`${name} → POS UAT (${parsed.length})`);
          continue;
        }
      } else if (kind === 'live') {
        const parsed = parseLiveSheetRows(sheet, masterLists.branches);
        if (parsed.length > 0) {
          liveTerminals = parsed;
          importedLive = true;
          importedSheets.push(`${name} → Integration (${parsed.length})`);
          continue;
        }
      } else if (kind === 'vendor') {
        const parsed = parseVendorSheetRows(sheet);
        if (parsed.length > 0) {
          vendors = parsed;
          importedSheets.push(`${name} → Vendor Information (${parsed.length})`);
          continue;
        }
      } else if (kind === 'pin') {
        const parsed = parseMerchantPinSheetRows(sheet, masterLists.branches);
        if (parsed.length > 0) {
          merchantPinLogs = parsed;
          importedSheets.push(`${name} → Merchant change PIN (${parsed.length})`);
          continue;
        }
      } else if (kind === 'onsite') {
        const parsed = parseOnSiteSheetRows(sheet, masterLists);
        if (parsed.length > 0) {
          onSiteActions = parsed;
          importedSheets.push(`${name} → On-Site Action (${parsed.length})`);
          continue;
        }
      } else if (kind === 'staff') {
        const staffNames = extractStaffNamesFromSheet(sheet);
        if (staffNames.length > 0) {
          masterLists.installBy = staffNames;
          masterLists.branches = deriveBranchesFromInstallBy(staffNames, masterLists.branches);
          importedSheets.push(`Install by (${staffNames.length})`);
          continue;
        }
      }
    }
  }

  // Auto-merge newly imported Installer Names and Branches into Master Lists when UAT, Live, or Installation Log sheets are imported
  if (importedUat || importedLive || importedInstaller) {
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

    if (importedUat) {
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
    if (importedLive) {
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
    if (importedInstaller) {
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
      ...fallback,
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
      const { types, batteryType } = parseImportedPosType(
        getField(r, ['TYPES', 'POS Type', 'Type', 'Terminal Type', 'Model']),
        getField(r, ['Battery Type', 'Battery', 'Power Type'])
      );
      return {
        id: `inst-imp-${i + 1}`,
        no: Number(getField(r, ['No.', 'No'])) || i + 1,
        types,
        batteryType,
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
  const wb = await readWorkbookFromFile(file);
  const exactCandidates = [
    'installer name',
    'installer report',
    'install log',
    'installation log',
    'monthly by installer',
    'pos installation',
    'installation',
  ];
  const preferred =
    wb.SheetNames.find((name) =>
      exactCandidates.some((candidate) => normHeader(name) === candidate)
    ) ??
    wb.SheetNames.find((name) =>
      ['installation log', 'installer report', 'installer name', 'install log', 'install report', 'installation'].some(
        (kw) => normHeader(name).includes(kw)
      )
    );
  const sheetOrder = preferred ? [preferred, ...wb.SheetNames.filter((n) => n !== preferred)] : wb.SheetNames;
  for (const name of sheetOrder) {
    const parsed = extractInstallerReportsFromSheet(wb.Sheets[name], masterLists.branches);
    if (parsed.length > 0) return parsed;
  }
  return [];
}
