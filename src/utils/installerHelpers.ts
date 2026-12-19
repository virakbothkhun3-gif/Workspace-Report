import { InstallerReportRecord } from '../types/pos';

export interface InstallerDuplicateAnalysis {
  duplicateRowIds: Set<string>;
  duplicateReasons: Map<string, string[]>;
  duplicateTidCount: number;
  duplicateSerialCount: number;
  duplicateCompositeCount: number;
  totalConflictingRows: number;
}

export interface MidSerialDuplicateGroup {
  kind: 'mid' | 'serial';
  key: string;
  label: string;
  records: InstallerReportRecord[];
}

export interface MidSerialDuplicateReport {
  midGroups: MidSerialDuplicateGroup[];
  serialGroups: MidSerialDuplicateGroup[];
  duplicateMidCount: number;
  duplicateSerialCount: number;
  totalGroups: number;
  totalAffectedRows: number;
}

export function normalizeMerchantStatus(value: string | undefined): string {
  const clean = (value ?? '').trim();
  if (!clean) return 'NEW';
  const lower = clean.toLowerCase();
  if (lower === 'new' || lower === 'new merchant' || lower === 'active') return 'NEW';
  if (lower === 'replace' || lower === 'replacement' || lower === 'replaced') return 'REPLACE';
  if (
    lower === 'hold' ||
    lower === 'on hold' ||
    lower === 'on-hold' ||
    lower === 'held' ||
    lower === 'pending' ||
    lower === 'inactive'
  ) {
    return 'HOLD';
  }
  return clean;
}

export function normalizeInstallType(
  value: string | undefined
): 'New Install' | 'Replace' | '' {
  const clean = (value ?? '').trim().toLowerCase();
  if (!clean) return '';
  if (clean === 'new' || clean === 'new install' || clean === 'new merchant') {
    return 'New Install';
  }
  if (clean === 'replace' || clean === 'replacement' || clean === 'replaced') {
    return 'Replace';
  }
  return '';
}

function makeCompositeKey(r: InstallerReportRecord): string {
  const merchant = (r.merchantName || '').trim().toLowerCase();
  const tid = (r.tid || '').trim().toLowerCase();
  const sn = (r.serialNumber || '').trim().toLowerCase();
  const date = (r.installDate || '').trim();
  const types = (r.types || '').trim().toLowerCase();
  if (tid || sn) return '';
  if (!merchant) return '';
  return `${merchant}::${types}::${date}`;
}

export function analyzeInstallerDuplicates(
  records: InstallerReportRecord[]
): InstallerDuplicateAnalysis {
  const tidMap = new Map<string, string[]>();
  const snMap = new Map<string, string[]>();
  const compositeMap = new Map<string, string[]>();

  for (const r of records) {
    const tidKey = (r.tid || '').trim().toLowerCase();
    if (tidKey) {
      const arr = tidMap.get(tidKey) ?? [];
      arr.push(r.id);
      tidMap.set(tidKey, arr);
    }

    const snKey = (r.serialNumber || '').trim().toLowerCase();
    if (snKey) {
      const arr = snMap.get(snKey) ?? [];
      arr.push(r.id);
      snMap.set(snKey, arr);
    }

    const compKey = makeCompositeKey(r);
    if (compKey) {
      const arr = compositeMap.get(compKey) ?? [];
      arr.push(r.id);
      compositeMap.set(compKey, arr);
    }
  }

  const duplicateRowIds = new Set<string>();
  const duplicateReasons = new Map<string, string[]>();
  let duplicateTidCount = 0;
  let duplicateSerialCount = 0;
  let duplicateCompositeCount = 0;

  const addReason = (id: string, reason: string) => {
    duplicateRowIds.add(id);
    const list = duplicateReasons.get(id) ?? [];
    if (!list.includes(reason)) list.push(reason);
    duplicateReasons.set(id, list);
  };

  for (const ids of tidMap.values()) {
    if (ids.length > 1) {
      duplicateTidCount += 1;
      for (const id of ids) addReason(id, 'Duplicate TID');
    }
  }

  for (const ids of snMap.values()) {
    if (ids.length > 1) {
      duplicateSerialCount += 1;
      for (const id of ids) addReason(id, 'Duplicate Serial Number');
    }
  }

  for (const ids of compositeMap.values()) {
    if (ids.length > 1) {
      duplicateCompositeCount += 1;
      for (const id of ids) addReason(id, 'Duplicate Merchant Entry');
    }
  }

  return {
    duplicateRowIds,
    duplicateReasons,
    duplicateTidCount,
    duplicateSerialCount,
    duplicateCompositeCount,
    totalConflictingRows: duplicateRowIds.size,
  };
}

function scoreRecordCompleteness(r: InstallerReportRecord): number {
  const fields = [
    r.types,
    r.serialNumber,
    r.tid,
    r.mid,
    r.merchantName,
    r.installType ?? '',
    r.location,
    r.status,
    r.address,
    r.posStand,
    r.posStandInstallDate,
    r.chargingDock,
    r.simCard,
    r.merchantStatus,
    r.installDate,
    r.installBy,
    r.zoneLead,
    r.branchCode,
    r.branchName,
  ];
  return fields.reduce((acc, f) => acc + (String(f ?? '').trim() ? 1 : 0), 0);
}

function mergeRecords(primary: InstallerReportRecord, secondary: InstallerReportRecord): InstallerReportRecord {
  const pick = (a: string, b: string) => (a.trim() ? a : b);
  return {
    ...primary,
    types: pick(primary.types, secondary.types),
    serialNumber: pick(primary.serialNumber, secondary.serialNumber),
    tid: pick(primary.tid, secondary.tid),
    mid: pick(primary.mid, secondary.mid),
    merchantName: pick(primary.merchantName, secondary.merchantName),
    installType: pick(primary.installType ?? '', secondary.installType ?? ''),
    location: pick(primary.location, secondary.location),
    status: pick(primary.status, secondary.status),
    address: pick(primary.address, secondary.address),
    posStand: pick(primary.posStand, secondary.posStand),
    posStandInstallDate: pick(primary.posStandInstallDate, secondary.posStandInstallDate),
    chargingDock: pick(primary.chargingDock, secondary.chargingDock),
    simCard: pick(primary.simCard, secondary.simCard),
    merchantStatus: pick(primary.merchantStatus, secondary.merchantStatus),
    installDate: pick(primary.installDate, secondary.installDate),
    installBy: pick(primary.installBy, secondary.installBy),
    zoneLead: pick(primary.zoneLead ?? '', secondary.zoneLead ?? ''),
    branchCode: pick(primary.branchCode, secondary.branchCode),
    branchName: pick(primary.branchName, secondary.branchName),
  };
}

/**
 * Merges and removes duplicate records by TID, Serial Number, or composite Merchant key,
 * keeping the most complete record and sequentially re-numbering No. 1..N.
 */
export function deduplicateInstallerRecords(records: InstallerReportRecord[]): {
  cleaned: InstallerReportRecord[];
  removedCount: number;
} {
  // Sort temporarily so higher-completeness & newer installDate records win as primary
  const indexed = records.map((rec, originalIndex) => ({
    rec,
    originalIndex,
    score: scoreRecordCompleteness(rec),
  }));

  const kept: Array<{ rec: InstallerReportRecord; originalIndex: number }> = [];
  const tidToIdx = new Map<string, number>();
  const snToIdx = new Map<string, number>();
  const compToIdx = new Map<string, number>();

  for (const item of indexed) {
    const r = item.rec;
    const tidKey = (r.tid || '').trim().toLowerCase();
    const snKey = (r.serialNumber || '').trim().toLowerCase();
    const compKey = makeCompositeKey(r);

    let matchIdx: number | undefined;
    if (tidKey && tidToIdx.has(tidKey)) matchIdx = tidToIdx.get(tidKey);
    if (matchIdx === undefined && snKey && snToIdx.has(snKey)) matchIdx = snToIdx.get(snKey);
    if (matchIdx === undefined && compKey && compToIdx.has(compKey)) matchIdx = compToIdx.get(compKey);

    if (matchIdx === undefined) {
      const nextIdx = kept.length;
      kept.push({ rec: r, originalIndex: item.originalIndex });
      if (tidKey) tidToIdx.set(tidKey, nextIdx);
      if (snKey) snToIdx.set(snKey, nextIdx);
      if (compKey) compToIdx.set(compKey, nextIdx);
    } else {
      const existing = kept[matchIdx].rec;
      const merged =
        scoreRecordCompleteness(r) > scoreRecordCompleteness(existing)
          ? mergeRecords(r, existing)
          : mergeRecords(existing, r);
      kept[matchIdx].rec = merged;
      const mergedTid = (merged.tid || '').trim().toLowerCase();
      const mergedSn = (merged.serialNumber || '').trim().toLowerCase();
      const mergedComp = makeCompositeKey(merged);
      if (mergedTid) tidToIdx.set(mergedTid, matchIdx);
      if (mergedSn) snToIdx.set(mergedSn, matchIdx);
      if (mergedComp) compToIdx.set(mergedComp, matchIdx);
    }
  }

  const cleaned = kept.map((item, idx) => ({
    ...item.rec,
    no: idx + 1,
  }));

  return {
    cleaned,
    removedCount: Math.max(0, records.length - cleaned.length),
  };
}

/**
 * Detects duplicate MID and duplicate Serial Number groups in Installation Log records
 * for Admin review and manual removal of incorrect entries.
 */
export function analyzeMidAndSerialDuplicates(
  records: InstallerReportRecord[]
): MidSerialDuplicateReport {
  const midBuckets = new Map<string, { label: string; rows: InstallerReportRecord[] }>();
  const serialBuckets = new Map<string, { label: string; rows: InstallerReportRecord[] }>();

  for (const r of records) {
    const rawMid = (r.mid || '').trim();
    if (rawMid) {
      const key = rawMid.toLowerCase();
      const existing = midBuckets.get(key);
      if (existing) {
        existing.rows.push(r);
      } else {
        midBuckets.set(key, { label: rawMid, rows: [r] });
      }
    }

    const rawSerial = (r.serialNumber || '').trim();
    if (rawSerial) {
      const key = rawSerial.toLowerCase();
      const existing = serialBuckets.get(key);
      if (existing) {
        existing.rows.push(r);
      } else {
        serialBuckets.set(key, { label: rawSerial, rows: [r] });
      }
    }
  }

  const sortRowsNewestFirst = (rows: InstallerReportRecord[]) =>
    [...rows].sort((a, b) => {
      const da = (a.installDate || '').trim();
      const db = (b.installDate || '').trim();
      if (da !== db) return db.localeCompare(da);
      return (b.no || 0) - (a.no || 0);
    });

  const midGroups: MidSerialDuplicateGroup[] = [];
  const affectedIds = new Set<string>();

  for (const [key, bucket] of midBuckets.entries()) {
    if (bucket.rows.length > 1) {
      midGroups.push({
        kind: 'mid',
        key: `mid:${key}`,
        label: bucket.label,
        records: sortRowsNewestFirst(bucket.rows),
      });
      for (const row of bucket.rows) affectedIds.add(row.id);
    }
  }

  const serialGroups: MidSerialDuplicateGroup[] = [];
  for (const [key, bucket] of serialBuckets.entries()) {
    if (bucket.rows.length > 1) {
      serialGroups.push({
        kind: 'serial',
        key: `serial:${key}`,
        label: bucket.label,
        records: sortRowsNewestFirst(bucket.rows),
      });
      for (const row of bucket.rows) affectedIds.add(row.id);
    }
  }

  const sortGroups = (a: MidSerialDuplicateGroup, b: MidSerialDuplicateGroup) =>
    b.records.length - a.records.length || a.label.localeCompare(b.label);

  midGroups.sort(sortGroups);
  serialGroups.sort(sortGroups);

  return {
    midGroups,
    serialGroups,
    duplicateMidCount: midGroups.length,
    duplicateSerialCount: serialGroups.length,
    totalGroups: midGroups.length + serialGroups.length,
    totalAffectedRows: affectedIds.size,
  };
}
