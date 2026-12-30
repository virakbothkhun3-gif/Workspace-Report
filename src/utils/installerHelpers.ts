import { InstallerReportRecord, LiveTerminal, SavedDuplicateAlert } from '../types/pos';

export interface InstallerDuplicateAnalysis {
  duplicateRowIds: Set<string>;
  duplicateReasons: Map<string, string[]>;
  duplicateTidCount: number;
  duplicateSerialCount: number;
  duplicateCompositeCount: number;
  totalConflictingRows: number;
}

export interface MidSerialDuplicateGroup {
  kind: 'mid' | 'serial' | 'mismatch';
  mismatchType?: 'different' | 'conflict';
  key: string;
  label: string;
  reason?: string;
  records: InstallerReportRecord[];
  liveMatches?: LiveTerminal[];
}

export interface MidSerialDuplicateReport {
  midGroups: MidSerialDuplicateGroup[];
  serialGroups: MidSerialDuplicateGroup[];
  mismatchGroups: MidSerialDuplicateGroup[];
  duplicateMidCount: number;
  duplicateSerialCount: number;
  mismatchCount: number;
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

export function normalizeBatteryType(
  value: string | undefined
): 'Non-Battery' | '' {
  const clean = (value ?? '').trim().toLowerCase();
  if (!clean) return '';
  if (
    clean === 'non-battery' ||
    clean === 'non battery' ||
    clean === 'nonbattery' ||
    clean === 'no battery' ||
    clean === 'without battery'
  ) {
    return 'Non-Battery';
  }
  return '';
}

export function normalizeIdentifier(val: string | undefined): string {
  return (val || '').trim().replace(/\s+/g, '').toLowerCase();
}

export function sanitizeSavedDuplicateAlerts(
  alerts: unknown
): SavedDuplicateAlert[] | undefined {
  if (!Array.isArray(alerts)) return undefined;
  const fallbackNow = new Date().toISOString();
  const seen = new Set<string>();
  const cleaned: SavedDuplicateAlert[] = [];

  for (const item of alerts) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<SavedDuplicateAlert>;
    const key = typeof raw.key === 'string' ? raw.key.trim() : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const kind =
      raw.kind === 'mid' || raw.kind === 'serial' || raw.kind === 'mismatch'
        ? raw.kind
        : 'mismatch';
    const mismatchType =
      raw.mismatchType === 'different' || raw.mismatchType === 'conflict'
        ? raw.mismatchType
        : undefined;
    const records = Array.isArray(raw.records)
      ? raw.records.filter(
          (r): r is InstallerReportRecord => Boolean(r && typeof r === 'object' && typeof r.id === 'string')
        )
      : [];
    const liveMatches = Array.isArray(raw.liveMatches)
      ? raw.liveMatches.filter(
          (lt): lt is LiveTerminal => Boolean(lt && typeof lt === 'object' && typeof lt.id === 'string')
        )
      : [];
    const firstDetectedAt =
      typeof raw.firstDetectedAt === 'string' && raw.firstDetectedAt.trim()
        ? raw.firstDetectedAt
        : fallbackNow;
    const lastDetectedAt =
      typeof raw.lastDetectedAt === 'string' && raw.lastDetectedAt.trim()
        ? raw.lastDetectedAt
        : firstDetectedAt;
    cleaned.push({
      key,
      kind,
      ...(mismatchType ? { mismatchType } : {}),
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label : key,
      ...(typeof raw.reason === 'string' && raw.reason.trim() ? { reason: raw.reason } : {}),
      records,
      ...(liveMatches.length > 0 ? { liveMatches } : {}),
      firstDetectedAt,
      lastDetectedAt,
      isActive: Boolean(raw.isActive),
    });
  }

  return cleaned;
}

function makeCompositeKey(r: InstallerReportRecord): string {
  const merchant = (r.merchantName || '').trim().toLowerCase();
  const tid = normalizeIdentifier(r.tid);
  const sn = normalizeIdentifier(r.serialNumber);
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
    const tidKey = normalizeIdentifier(r.tid);
    if (tidKey) {
      const arr = tidMap.get(tidKey) ?? [];
      arr.push(r.id);
      tidMap.set(tidKey, arr);
    }

    const snKey = normalizeIdentifier(r.serialNumber);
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
    r.batteryType ?? '',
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
    r.remark ?? '',
  ];
  return fields.reduce((acc, f) => acc + (String(f ?? '').trim() ? 1 : 0), 0);
}

function mergeRecords(primary: InstallerReportRecord, secondary: InstallerReportRecord): InstallerReportRecord {
  const pick = (a: string, b: string) => (a.trim() ? a : b);
  return {
    ...primary,
    types: pick(primary.types, secondary.types),
    batteryType: pick(primary.batteryType ?? '', secondary.batteryType ?? ''),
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
    remark: pick(primary.remark ?? '', secondary.remark ?? ''),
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
    const tidKey = normalizeIdentifier(r.tid);
    const snKey = normalizeIdentifier(r.serialNumber);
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
      const mergedTid = normalizeIdentifier(merged.tid);
      const mergedSn = normalizeIdentifier(merged.serialNumber);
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
 * Detects duplicate MID, duplicate Serial Number, and TID/MID mismatches
 * across Installation Log records (and optionally cross-checked against Live Terminals).
 */
export function analyzeMidAndSerialDuplicates(
  records: InstallerReportRecord[],
  liveTerminals: LiveTerminal[] = []
): MidSerialDuplicateReport {
  const midBuckets = new Map<string, { label: string; rows: InstallerReportRecord[] }>();
  const serialBuckets = new Map<string, { label: string; rows: InstallerReportRecord[] }>();
  const tidBuckets = new Map<string, { label: string; rows: InstallerReportRecord[] }>();

  for (const r of records) {
    const rawMid = (r.mid || '').trim();
    const midKey = normalizeIdentifier(rawMid);
    if (midKey) {
      const existing = midBuckets.get(midKey);
      if (existing) {
        existing.rows.push(r);
      } else {
        midBuckets.set(midKey, { label: rawMid, rows: [r] });
      }
    }

    const rawSerial = (r.serialNumber || '').trim();
    const snKey = normalizeIdentifier(rawSerial);
    if (snKey) {
      const existing = serialBuckets.get(snKey);
      if (existing) {
        existing.rows.push(r);
      } else {
        serialBuckets.set(snKey, { label: rawSerial, rows: [r] });
      }
    }

    const rawTid = (r.tid || '').trim();
    const tidKey = normalizeIdentifier(rawTid);
    if (tidKey) {
      const existing = tidBuckets.get(tidKey);
      if (existing) {
        existing.rows.push(r);
      } else {
        tidBuckets.set(tidKey, { label: rawTid, rows: [r] });
      }
    }
  }

  const liveByTid = new Map<string, LiveTerminal[]>();
  const liveByMid = new Map<string, LiveTerminal[]>();
  for (const lt of liveTerminals) {
    const tidKey = normalizeIdentifier(lt.tid);
    const midKey = normalizeIdentifier(lt.mid);
    if (tidKey) {
      const arr = liveByTid.get(tidKey) ?? [];
      arr.push(lt);
      liveByTid.set(tidKey, arr);
    }
    if (midKey) {
      const arr = liveByMid.get(midKey) ?? [];
      arr.push(lt);
      liveByMid.set(midKey, arr);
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

  const mismatchGroups: MidSerialDuplicateGroup[] = [];
  const flaggedMismatchRowIds = new Set<string>();
  const normalizeId = (val: string | undefined) =>
    (val || '').trim().replace(/\s+/g, '').toLowerCase();

  // 1) Intra-sheet conflict: same TID appears on multiple Installation Log rows with different MIDs
  for (const [tidKey, bucket] of tidBuckets.entries()) {
    if (bucket.rows.length > 1) {
      const distinctMids = new Set(
        bucket.rows
          .map((row) => normalizeId(row.mid))
          .filter(Boolean)
      );
      if (distinctMids.size > 1) {
        mismatchGroups.push({
          kind: 'mismatch',
          mismatchType: 'conflict',
          key: `mismatch:inst-tid:${tidKey}`,
          label: `TID ${bucket.label}`,
          reason: 'Same TID has different MID values in Installation Log',
          records: sortRowsNewestFirst(bucket.rows),
        });
        for (const row of bucket.rows) {
          affectedIds.add(row.id);
          flaggedMismatchRowIds.add(row.id);
        }
      }
    }
  }

  // 2) Cross-sheet mismatch: Installation Log row vs Live Terminals
  if (liveTerminals.length > 0) {
    for (const r of records) {
      if (flaggedMismatchRowIds.has(r.id)) continue;
      const rawTid = (r.tid || '').trim();
      const rawMid = (r.mid || '').trim();
      if (!rawTid || !rawMid) continue;

      const tidKey = normalizeIdentifier(rawTid);
      const midKey = normalizeIdentifier(rawMid);

      const tidMatches = (liveByTid.get(tidKey) ?? []).filter((lt) =>
        (lt.mid || '').trim()
      );
      if (
        tidMatches.length > 0 &&
        !tidMatches.some((lt) => normalizeIdentifier(lt.mid) === midKey)
      ) {
        mismatchGroups.push({
          kind: 'mismatch',
          mismatchType: 'conflict',
          key: `mismatch:live-tid:${r.id}`,
          label: `TID ${rawTid}`,
          reason: 'MID does not match Live Terminals for this TID',
          records: [r],
          liveMatches: tidMatches,
        });
        affectedIds.add(r.id);
        flaggedMismatchRowIds.add(r.id);
        continue;
      }

      const midMatches = (liveByMid.get(midKey) ?? []).filter((lt) =>
        (lt.tid || '').trim()
      );
      if (
        midMatches.length > 0 &&
        !midMatches.some((lt) => normalizeIdentifier(lt.tid) === tidKey)
      ) {
        mismatchGroups.push({
          kind: 'mismatch',
          mismatchType: 'conflict',
          key: `mismatch:live-mid:${r.id}`,
          label: `MID ${rawMid}`,
          reason: 'TID does not match Live Terminals for this MID',
          records: [r],
          liveMatches: midMatches,
        });
        affectedIds.add(r.id);
        flaggedMismatchRowIds.add(r.id);
      }
    }
  }

  // 3) Direct row check: compare the last 8 digits of MID against TID
  const flaggedMidTidPairs = new Set<string>();
  const makePairKey = (mid: string | undefined, tid: string | undefined) => {
    const m = isMidTidMismatch(mid, tid);
    return m.mismatch ? `${m.midLast8}|${m.tidDigits}` : '';
  };

  for (const r of sortRowsNewestFirst(records)) {
    const pairKey = makePairKey(r.mid, r.tid);
    if (pairKey) flaggedMidTidPairs.add(pairKey);
    if (flaggedMismatchRowIds.has(r.id)) continue;
    const rawTid = (r.tid || '').trim();
    const rawMid = (r.mid || '').trim();
    const check = isMidTidMismatch(rawMid, rawTid);

    if (check.mismatch) {
      mismatchGroups.push({
        kind: 'mismatch',
        mismatchType: 'different',
        key: `mismatch:diff:${r.id}`,
        label: `MID(...${check.midLast8}) ≠ TID ${rawTid}`,
        reason: `Last 8 digits of MID (${check.midLast8}) do not match TID (${rawTid})`,
        records: [r],
      });
      affectedIds.add(r.id);
    }
  }

  // 4) Direct check on Live Terminals for MID (last 8) ≠ TID not already flagged in Installation Log
  for (const lt of liveTerminals) {
    const rawTid = (lt.tid || '').trim();
    const rawMid = (lt.mid || '').trim();
    const check = isMidTidMismatch(rawMid, rawTid);
    if (!check.mismatch) continue;
    const pairKey = `${check.midLast8}|${check.tidDigits}`;
    if (flaggedMidTidPairs.has(pairKey)) continue;
    flaggedMidTidPairs.add(pairKey);
    mismatchGroups.push({
      kind: 'mismatch',
      mismatchType: 'different',
      key: `mismatch:live-diff:${lt.id}`,
      label: `Live MID(...${check.midLast8}) ≠ TID ${rawTid}`,
      reason: `Last 8 digits of Live Terminal MID (${check.midLast8}) do not match TID (${rawTid})`,
      records: [],
      liveMatches: [lt],
    });
    affectedIds.add(`live:${lt.id}`);
  }

  const sortGroups = (a: MidSerialDuplicateGroup, b: MidSerialDuplicateGroup) =>
    b.records.length - a.records.length || a.label.localeCompare(b.label);

  midGroups.sort(sortGroups);
  serialGroups.sort(sortGroups);
  mismatchGroups.sort((a, b) => {
    const aIsConflict = a.mismatchType === 'conflict' ? 0 : 1;
    const bIsConflict = b.mismatchType === 'conflict' ? 0 : 1;
    if (aIsConflict !== bIsConflict) return aIsConflict - bIsConflict;
    return sortGroups(a, b);
  });

  return {
    midGroups,
    serialGroups,
    mismatchGroups,
    duplicateMidCount: midGroups.length,
    duplicateSerialCount: serialGroups.length,
    mismatchCount: mismatchGroups.length,
    totalGroups: midGroups.length + serialGroups.length + mismatchGroups.length,
    totalAffectedRows: affectedIds.size,
  };
}

function toSavedAlertSnapshot(
  group: MidSerialDuplicateGroup,
  firstDetectedAt: string,
  lastDetectedAt: string,
  isActive: boolean
): SavedDuplicateAlert {
  return {
    key: group.key,
    kind: group.kind,
    ...(group.mismatchType ? { mismatchType: group.mismatchType } : {}),
    label: group.label,
    ...(group.reason ? { reason: group.reason } : {}),
    records: group.records,
    ...(group.liveMatches && group.liveMatches.length > 0
      ? { liveMatches: group.liveMatches }
      : {}),
    firstDetectedAt,
    lastDetectedAt,
    isActive,
  };
}

/**
 * Merges persisted alerts with currently detected alerts for display without
 * mutating workspace state (safe for initial loads without extra KV writes).
 */
export function buildEffectiveDuplicateAlerts(
  savedAlerts: SavedDuplicateAlert[] | undefined,
  dismissedKeys: string[] | undefined,
  records: InstallerReportRecord[],
  liveTerminals: LiveTerminal[] = []
): SavedDuplicateAlert[] {
  const report = analyzeMidAndSerialDuplicates(records, liveTerminals);
  const currentGroups = [
    ...report.mismatchGroups,
    ...report.midGroups,
    ...report.serialGroups,
  ];
  const currentByKey = new Map<string, MidSerialDuplicateGroup>();
  for (const g of currentGroups) {
    currentByKey.set(g.key, g);
  }
  const dismissedSet = new Set(dismissedKeys ?? []);
  const result: SavedDuplicateAlert[] = [];
  const seen = new Set<string>();
  const fallbackNow = new Date().toISOString();

  const safeSaved = sanitizeSavedDuplicateAlerts(savedAlerts) ?? [];
  for (const alert of safeSaved) {
    if (seen.has(alert.key)) continue;
    seen.add(alert.key);
    const liveGroup = currentByKey.get(alert.key);
    if (liveGroup) {
      result.push(
        toSavedAlertSnapshot(
          liveGroup,
          alert.firstDetectedAt || fallbackNow,
          alert.lastDetectedAt || fallbackNow,
          true
        )
      );
    } else {
      result.push({ ...alert, isActive: false });
    }
  }

  for (const g of currentGroups) {
    if (seen.has(g.key) || dismissedSet.has(g.key)) continue;
    seen.add(g.key);
    result.push(toSavedAlertSnapshot(g, fallbackNow, fallbackNow, true));
  }

  return result;
}

/**
 * Snapshots previously detected alerts before applying a data mutation, then
 * merges newly detected alerts after the mutation so resolved or edited alerts
 * stay persisted and visible until an Admin explicitly removes them.
 */
export function syncSavedDuplicateAlerts(params: {
  prevSaved: SavedDuplicateAlert[] | undefined;
  prevDismissed: string[] | undefined;
  prevRecords: InstallerReportRecord[];
  prevLiveTerminals: LiveTerminal[];
  nextRecords: InstallerReportRecord[];
  nextLiveTerminals: LiveTerminal[];
  nowIso?: string;
}): {
  savedDuplicateAlerts: SavedDuplicateAlert[];
  dismissedDuplicateAlertKeys: string[];
} {
  const now = params.nowIso ?? new Date().toISOString();
  const dismissedPrev = new Set(params.prevDismissed ?? []);
  const byKey = new Map<string, SavedDuplicateAlert>();

  // 1) Seed from existing saved alerts (sanitized against legacy/corrupted entries)
  for (const alert of sanitizeSavedDuplicateAlerts(params.prevSaved) ?? []) {
    byKey.set(alert.key, alert);
  }

  // 2) Ensure alerts active right before this mutation are captured so they stay kept
  const prevReport = analyzeMidAndSerialDuplicates(
    params.prevRecords,
    params.prevLiveTerminals
  );
  for (const g of [
    ...prevReport.mismatchGroups,
    ...prevReport.midGroups,
    ...prevReport.serialGroups,
  ]) {
    if (dismissedPrev.has(g.key)) continue;
    const existing = byKey.get(g.key);
    byKey.set(
      g.key,
      toSavedAlertSnapshot(
        g,
        existing?.firstDetectedAt || now,
        existing?.lastDetectedAt || now,
        true
      )
    );
  }

  // 3) Evaluate next state and update active flags without deleting kept alerts
  const nextReport = analyzeMidAndSerialDuplicates(
    params.nextRecords,
    params.nextLiveTerminals
  );
  const nextGroups = [
    ...nextReport.mismatchGroups,
    ...nextReport.midGroups,
    ...nextReport.serialGroups,
  ];
  const nextByKey = new Map<string, MidSerialDuplicateGroup>();
  for (const g of nextGroups) {
    nextByKey.set(g.key, g);
  }

  const savedDuplicateAlerts: SavedDuplicateAlert[] = [];
  const added = new Set<string>();

  for (const [key, alert] of byKey.entries()) {
    added.add(key);
    const liveGroup = nextByKey.get(key);
    if (liveGroup) {
      savedDuplicateAlerts.push(
        toSavedAlertSnapshot(liveGroup, alert.firstDetectedAt || now, now, true)
      );
    } else {
      savedDuplicateAlerts.push({
        ...alert,
        isActive: false,
      });
    }
  }

  for (const g of nextGroups) {
    if (added.has(g.key) || dismissedPrev.has(g.key)) continue;
    added.add(g.key);
    savedDuplicateAlerts.push(toSavedAlertSnapshot(g, now, now, true));
  }

  // Only keep dismissed keys while the issue is still actively present
  const dismissedDuplicateAlertKeys = Array.from(dismissedPrev).filter((k) =>
    nextByKey.has(k)
  );

  return { savedDuplicateAlerts, dismissedDuplicateAlertKeys };
}

export interface SavedDuplicateAlertsSummary {
  midGroups: SavedDuplicateAlert[];
  serialGroups: SavedDuplicateAlert[];
  mismatchGroups: SavedDuplicateAlert[];
  duplicateMidCount: number;
  duplicateSerialCount: number;
  mismatchCount: number;
  keptCount: number;
  activeCount: number;
  totalGroups: number;
  totalAffectedRows: number;
}

export function summarizeSavedDuplicateAlerts(
  alerts: SavedDuplicateAlert[]
): SavedDuplicateAlertsSummary {
  const sortAlerts = (a: SavedDuplicateAlert, b: SavedDuplicateAlert) => {
    const aActive = a.isActive ? 0 : 1;
    const bActive = b.isActive ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    if (a.kind === 'mismatch' && b.kind === 'mismatch') {
      const aConflict = a.mismatchType === 'conflict' ? 0 : 1;
      const bConflict = b.mismatchType === 'conflict' ? 0 : 1;
      if (aConflict !== bConflict) return aConflict - bConflict;
    }
    return (
      b.records.length - a.records.length ||
      String(a.label || '').localeCompare(String(b.label || ''))
    );
  };

  const midGroups: SavedDuplicateAlert[] = [];
  const serialGroups: SavedDuplicateAlert[] = [];
  const mismatchGroups: SavedDuplicateAlert[] = [];
  const affectedIds = new Set<string>();
  let keptCount = 0;
  let activeCount = 0;

  for (const alert of sanitizeSavedDuplicateAlerts(alerts) ?? []) {
    if (alert.isActive) {
      activeCount += 1;
    } else {
      keptCount += 1;
    }
    for (const r of alert.records) {
      affectedIds.add(r.id);
    }
    for (const lt of alert.liveMatches ?? []) {
      affectedIds.add(`live:${lt.id}`);
    }
    if (alert.kind === 'mid') {
      midGroups.push(alert);
    } else if (alert.kind === 'serial') {
      serialGroups.push(alert);
    } else {
      mismatchGroups.push(alert);
    }
  }

  midGroups.sort(sortAlerts);
  serialGroups.sort(sortAlerts);
  mismatchGroups.sort(sortAlerts);

  return {
    midGroups,
    serialGroups,
    mismatchGroups,
    duplicateMidCount: midGroups.length,
    duplicateSerialCount: serialGroups.length,
    mismatchCount: mismatchGroups.length,
    keptCount,
    activeCount,
    totalGroups: midGroups.length + serialGroups.length + mismatchGroups.length,
    totalAffectedRows: affectedIds.size,
  };
}

/**
 * Checks whether the last 8 digits of MID match TID.
 * Returns { mismatch: false } if either value is blank.
 */
export function isMidTidMismatch(
  mid: string | undefined,
  tid: string | undefined
): {
  mismatch: boolean;
  midLast8: string;
  tidDigits: string;
} {
  const cleanId = (val: string | undefined) => {
    const trimmed = (val || '').trim().replace(/\s+/g, '').toLowerCase();
    const digitsOnly = trimmed.replace(/\D/g, '');
    return digitsOnly.length > 0 ? digitsOnly : trimmed;
  };
  const rawMid = (mid || '').trim();
  const rawTid = (tid || '').trim();
  if (!rawMid || !rawTid) {
    return { mismatch: false, midLast8: '', tidDigits: '' };
  }
  const midDigits = cleanId(rawMid);
  const midLast8 = midDigits.length > 8 ? midDigits.slice(-8) : midDigits;
  const tidDigits = cleanId(rawTid);
  return {
    mismatch: midLast8 !== tidDigits,
    midLast8,
    tidDigits,
  };
}
