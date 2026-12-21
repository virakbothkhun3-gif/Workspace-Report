import { findStaffDirectoryEntry, STAFF_DIRECTORY } from '../data/staffDirectory';
import { formatBranchEntry } from './branchHelpers';

export interface ParsedInstallByEntry {
  staffId: string;
  name: string;
  branchCode: string;
  branchName: string;
  raw: string;
}

function cleanField(val: string): string {
  return val.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

export function formatInstallByEntry(entry: {
  staffId?: string;
  name: string;
  branchCode?: string;
  branchName?: string;
}): string {
  const staffId = cleanField(entry.staffId ?? '');
  const name = cleanField(entry.name);
  const branchCode = cleanField(entry.branchCode ?? '');
  const branchName = cleanField(entry.branchName ?? '');

  if (!name) return '';
  if (!staffId && !branchCode && !branchName) return name;
  return `${staffId} | ${name} | ${branchCode} | ${branchName}`;
}

export function parseInstallByEntry(rawEntry: string): ParsedInstallByEntry {
  const trimmed = cleanField(rawEntry);
  if (!trimmed) {
    return { staffId: '', name: '', branchCode: '', branchName: '', raw: '' };
  }

  if (trimmed.includes('|')) {
    const parts = trimmed.split('|').map((p) => cleanField(p));
    if (parts.length >= 2) {
      const [staffId = '', name = '', branchCode = '', branchName = ''] = parts;
      if (name) {
        return {
          staffId,
          name,
          branchCode,
          branchName,
          raw: trimmed,
        };
      }
    }
  }

  if (rawEntry.includes('\t')) {
    const cols = rawEntry.split('\t').map((c) => cleanField(c));
    if (cols.length >= 2 && cols[1]) {
      return {
        staffId: cols[0] ?? '',
        name: cols[1] ?? '',
        branchCode: cols[2] ?? '',
        branchName: cols[3] ?? '',
        raw: formatInstallByEntry({
          staffId: cols[0] ?? '',
          name: cols[1] ?? '',
          branchCode: cols[2] ?? '',
          branchName: cols[3] ?? '',
        }),
      };
    }
  }

  const dirMatch = findStaffDirectoryEntry(trimmed);
  if (dirMatch) {
    return {
      staffId: dirMatch.staffId,
      name: dirMatch.name,
      branchCode: dirMatch.branchCode,
      branchName: dirMatch.branchName,
      raw: trimmed,
    };
  }

  return {
    staffId: '',
    name: trimmed,
    branchCode: '',
    branchName: '',
    raw: trimmed,
  };
}

export function formatInstallByLabel(parsed: ParsedInstallByEntry): string {
  const parts: string[] = [];
  if (parsed.staffId) parts.push(`ID ${parsed.staffId}`);
  if (parsed.branchCode && parsed.branchName) {
    parts.push(`${parsed.branchCode} ${parsed.branchName}`);
  } else if (parsed.branchCode || parsed.branchName) {
    parts.push(parsed.branchCode || parsed.branchName);
  }
  return parts.length > 0 ? `${parsed.name} (${parts.join(' · ')})` : parsed.name;
}

export function deriveBranchesFromInstallBy(
  installByEntries: string[],
  fallbackBranches: string[] = []
): string[] {
  const branchMap = new Map<string, { code: string; name: string }>();
  for (const raw of installByEntries) {
    const parsed = parseInstallByEntry(raw);
    if (parsed.branchCode || parsed.branchName) {
      const code = parsed.branchCode;
      const name = parsed.branchName || parsed.branchCode;
      const key = `${code.toLowerCase()}::${name.toLowerCase()}`;
      if (!branchMap.has(key)) {
        branchMap.set(key, { code, name });
      }
    }
  }

  if (branchMap.size === 0) return fallbackBranches;

  return Array.from(branchMap.values())
    .sort(
      (a, b) =>
        a.code.localeCompare(b.code, undefined, { numeric: true }) ||
        a.name.localeCompare(b.name)
    )
    .map((b) => formatBranchEntry(b.code, b.name));
}

function normalizeStaffKey(value: string): string {
  return value
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .replace(/[.,_\-/'()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSortedKey(value: string): string {
  const norm = normalizeStaffKey(value);
  if (!norm) return '';
  return norm.split(' ').sort().join(' ');
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function resolveStaffMatch(
  inputName: string,
  installByEntries: string[] = [],
  allowFuzzy = true
): ParsedInstallByEntry | undefined {
  const normInput = normalizeStaffKey(inputName);
  if (!normInput) return undefined;

  const candidates: ParsedInstallByEntry[] = [];
  const seen = new Set<string>();

  for (const raw of installByEntries) {
    const parsed = parseInstallByEntry(raw);
    if (!parsed.name || !parsed.branchCode) continue;
    const key = normalizeStaffKey(parsed.name);
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(parsed);
    }
  }
  for (const s of STAFF_DIRECTORY) {
    if (!s.name || !s.branchCode) continue;
    const key = normalizeStaffKey(s.name);
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push({
        staffId: s.staffId,
        name: s.name,
        branchCode: s.branchCode,
        branchName: s.branchName,
        raw: s.name,
      });
    }
  }

  // 1) Exact normalized match (ignores case, extra spaces, punctuation)
  const exact = candidates.find((c) => normalizeStaffKey(c.name) === normInput);
  if (exact) return exact;

  // 2) Reordered words match (e.g., "Khun Virakboth" vs "Virakboth Khun")
  const sortedInput = tokenSortedKey(inputName);
  const reordered = candidates.find((c) => tokenSortedKey(c.name) === sortedInput);
  if (reordered) return reordered;

  if (!allowFuzzy || normInput.length < 3) return undefined;

  // 3) Minor-typo fuzzy match (allow 1 char diff for short names, 2 chars for >= 5 chars)
  const compactInput = normInput.replace(/\s+/g, '');
  const maxDist = compactInput.length >= 6 ? 2 : 1;

  let best: ParsedInstallByEntry | undefined;
  let bestDist = Infinity;
  let tie = false;

  for (const c of candidates) {
    const normCand = normalizeStaffKey(c.name);
    const compactCand = normCand.replace(/\s+/g, '');
    const d1 = levenshteinDistance(compactInput, compactCand);
    const d2 = levenshteinDistance(sortedInput.replace(/\s+/g, ''), tokenSortedKey(c.name).replace(/\s+/g, ''));
    const dist = Math.min(d1, d2);
    if (dist > maxDist) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
      tie = false;
    } else if (dist === bestDist) {
      tie = true;
    }
  }

  return !tie ? best : undefined;
}
