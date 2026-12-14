export interface BranchEntry {
  code: string;
  name: string;
  raw: string;
}

export function parseBranchEntry(entry: string): BranchEntry {
  const trimmed = entry.trim();
  if (!trimmed) return { code: '', name: '', raw: '' };

  const match = trimmed.match(/^([^\-|—]+?)\s*(?:-|—|\|)\s*(.+)$/);
  if (match) {
    return {
      code: match[1].trim(),
      name: match[2].trim(),
      raw: trimmed,
    };
  }

  return {
    code: trimmed,
    name: trimmed,
    raw: trimmed,
  };
}

export function formatBranchEntry(code: string, name: string): string {
  const c = code.trim();
  const n = name.trim();
  if (c && n) return `${c} - ${n}`;
  return c || n;
}

export function findBranchByCode(
  branches: string[],
  code: string
): BranchEntry | undefined {
  const target = code.trim().toLowerCase();
  if (!target) return undefined;
  return branches
    .map(parseBranchEntry)
    .find((b) => b.code.toLowerCase() === target);
}
