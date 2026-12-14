import { findStaffDirectoryEntry } from '../data/staffDirectory';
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
