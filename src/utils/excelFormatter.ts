import ExcelJS from 'exceljs';

// Brand palette aligned with the application UI
export const EXCEL_COLORS = {
  primaryDark: 'FF005D7B', // Header banner & table header fill
  primaryAccent: 'FF00A3C7', // Accent bar & header bottom rule
  primaryLight: 'FFE6F4F8', // Soft tint for totals / KPI labels
  zebraRow: 'FFF4FAFC', // Subtle alternating row stripe
  metaBg: 'FFF0F8FB', // Metadata bar fill
  white: 'FFFFFFFF',
  textDark: 'FF0E2A35',
  textMuted: 'FF426673',
  borderLight: 'FFD2E4EB',
  borderStrong: 'FF005D7B',
  greenBg: 'FFE6F4EA',
  greenText: 'FF137333',
  orangeBg: 'FFFEF3C7',
  orangeText: 'FFB45309',
  redBg: 'FFFEE2E2',
  redText: 'FFB91C1C',
  blueBg: 'FFE0F2FE',
  blueText: 'FF0369A1',
  slateBg: 'FFF1F5F9',
  slateText: 'FF475569',
} as const;

const FONT_NAME = 'Calibri';

export type ExcelColumnAlign = 'left' | 'center' | 'right';
export type ExcelColumnKind = 'text' | 'id' | 'number' | 'date' | 'status' | 'wrap' | 'index';

export interface StyledSheetOptions {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
  tabColor?: string;
  /** Add a formula-driven Totals row summing numeric columns (use only for summary/report sheets). */
  includeTotalsRow?: boolean;
  /** Optional explicit label for the Totals row first text cell. */
  totalsLabel?: string;
  /** Custom column widths (keyed by exact header name). */
  columnWidths?: Record<string, number>;
  /** Mark specific headers as status badges for soft green/amber/red fill styling. */
  statusColumns?: string[];
  /** Show subtle worksheet gridlines (default true on data sheets). */
  showGridLines?: boolean;
  /** Landscape print setup (default true). */
  landscape?: boolean;
}

const INDEX_HEADER_RE = /^(no\.?|#|index)$/i;
const ID_HEADER_RE =
  /\b(mid|tid|serial|s\/n|staff\s*id|branch\s*code|contact\s*number|phone|tel|id)\b/i;
const DATE_HEADER_RE = /\b(date|period|month|updated|created)\b/i;
const WRAP_HEADER_RE =
  /\b(address|remark|remarks|note|notes|reason|description|issue\/request)\b/i;
const STATUS_HEADER_RE =
  /\b(status|aging\s*status|readiness|support|install\s*type|pin\s*action)\b/i;
const NUMBER_HEADER_RE =
  /\b(total|count|live|pending|inactive|issued|returned|overdue|handled|days\s*pending|fleet|year)\b/i;

function inferColumnKind(
  header: string,
  statusColumns?: Set<string>
): ExcelColumnKind {
  if (INDEX_HEADER_RE.test(header.trim())) return 'index';
  if (statusColumns?.has(header)) return 'status';
  if (STATUS_HEADER_RE.test(header) && !/^live\s*status$/i.test(header)) {
    return 'status';
  }
  if (ID_HEADER_RE.test(header)) return 'id';
  if (WRAP_HEADER_RE.test(header)) return 'wrap';
  if (DATE_HEADER_RE.test(header)) return 'date';
  if (NUMBER_HEADER_RE.test(header)) return 'number';
  return 'text';
}

function getColumnAlignment(kind: ExcelColumnKind): ExcelColumnAlign {
  switch (kind) {
    case 'index':
    case 'date':
    case 'status':
      return 'center';
    case 'number':
      return 'right';
    default:
      return 'left';
  }
}

function getStatusColors(raw: unknown): { bg: string; fg: string } | null {
  const val = String(raw ?? '').trim().toUpperCase();
  if (!val || val === '—' || val === '-') return null;

  if (
    /^(LIVE|ACTIVE|NEW|NEW INSTALL|COMPLETED|DONE|READY|APPROVED|RETURNED|YES|SUPPORTED|OK|PASS|PASSED|ON TRACK|NORMAL)$/.test(
      val
    ) ||
    /\b(SUPPORTED|READY|COMPLETED|NORMAL)\b/.test(val) &&
      !/\b(NOT|UN|NON|NO|PENDING|PARTIAL|OVERDUE)\b/.test(val)
  ) {
    return { bg: EXCEL_COLORS.greenBg, fg: EXCEL_COLORS.greenText };
  }

  if (
    /^(HOLD|ON HOLD|CANCELLED|CANCELED|FAILED|FAIL|OVERDUE|ERROR|REJECTED|NO|NOT SUPPORTED|UNSUPPORTED|DISABLED|BLOCKED)$/.test(
      val
    ) ||
    /(> *1 *YEAR|OVERDUE|NOT SUPPORTED|ON HOLD)/.test(val)
  ) {
    return { bg: EXCEL_COLORS.redBg, fg: EXCEL_COLORS.redText };
  }

  if (
    /^(PENDING|REPLACE|IN PROGRESS|SCHEDULED|TESTING|UAT|PARTIAL|INACTIVE|WAIT|WAITING|REVIEW|FOLLOW UP|NON-BATTERY|NON BATTERY)$/.test(
      val
    ) ||
    /\b(PENDING|TESTING|PARTIAL|PROGRESS|SCHEDULED|REPLACE|NON-BATTERY|NON BATTERY)\b/.test(val)
  ) {
    return { bg: EXCEL_COLORS.orangeBg, fg: EXCEL_COLORS.orangeText };
  }

  if (/\b(RESET|CHANGE|UNLOCK|PIN)\b/.test(val)) {
    return { bg: EXCEL_COLORS.blueBg, fg: EXCEL_COLORS.blueText };
  }

  return null;
}

function excelColumnLetter(colNumber: number): string {
  let num = colNumber;
  let result = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    num = Math.floor((num - 1) / 26);
  }
  return result;
}

function formatExportTimestamp(date = new Date()): string {
  try {
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function sanitizeCellValue(value: unknown, kind: ExcelColumnKind): ExcelJS.CellValue {
  if (value === null || value === undefined || value === '') return '';
  if (kind === 'id') {
    // Always preserve leading zeros and prevent scientific notation for MID/TID/Serial/Code
    return String(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (kind === 'number' || kind === 'index') {
    const parsed = Number(value);
    if (String(value).trim() !== '' && Number.isFinite(parsed)) {
      return parsed;
    }
  }
  if (value instanceof Date) return value;
  return String(value);
}

function estimateRowHeight(
  rowValues: unknown[],
  colWidths: number[],
  colKinds: ExcelColumnKind[]
): number {
  let maxLines = 1;
  for (let i = 0; i < rowValues.length; i += 1) {
    if (colKinds[i] !== 'wrap' && colKinds[i] !== 'text') continue;
    const text = String(rowValues[i] ?? '');
    if (!text) continue;
    const width = Math.max(10, colWidths[i] - 3);
    const segments = text.split(/\r?\n/);
    let lines = 0;
    for (const seg of segments) {
      lines += Math.max(1, Math.ceil(seg.length / width));
    }
    if (lines > maxLines) maxLines = lines;
  }
  const capped = Math.min(maxLines, 6);
  return Math.max(21, capped * 14 + 7);
}

function thinBorder(argb: string = EXCEL_COLORS.borderLight): Partial<ExcelJS.Borders> {
  return {
    top: { style: 'thin', color: { argb } },
    left: { style: 'thin', color: { argb } },
    bottom: { style: 'thin', color: { argb } },
    right: { style: 'thin', color: { argb } },
  };
}

export function sanitizeWorksheetName(raw: string): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Sheet1').slice(0, 31);
}

export function createBrandedWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'POS Operations Workspace';
  wb.lastModifiedBy = 'POS Operations Workspace';
  wb.created = new Date();
  wb.modified = new Date();
  wb.properties.date1904 = false;
  return wb;
}

export function addStyledDataSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  options: StyledSheetOptions
): ExcelJS.Worksheet {
  const {
    title,
    subtitle,
    headers,
    rows,
    tabColor = EXCEL_COLORS.primaryDark,
    includeTotalsRow = false,
    totalsLabel = 'Total',
    columnWidths = {},
    statusColumns,
    showGridLines = true,
    landscape = true,
  } = options;

  const safeName = sanitizeWorksheetName(sheetName);
  const ws = wb.addWorksheet(safeName, {
    properties: {
      tabColor: { argb: tabColor },
      defaultRowHeight: 21,
    },
    views: [
      {
        state: 'frozen',
        ySplit: 4,
        showGridLines,
      },
    ],
    pageSetup: {
      orientation: landscape ? 'landscape' : 'portrait',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.45,
        bottom: 0.5,
        header: 0.25,
        footer: 0.25,
      },
      horizontalCentered: false,
    },
  });

  const colCount = Math.max(1, headers.length);
  const lastColLetter = excelColumnLetter(colCount);
  const statusSet = statusColumns ? new Set(statusColumns) : undefined;
  const colKinds = headers.map((h) => inferColumnKind(h, statusSet));
  const colAligns = colKinds.map(getColumnAlignment);

  // Determine which columns have purely numeric values (for Totals row)
  const numericCols = headers.map((_, colIdx) => {
    const kind = colKinds[colIdx];
    if (kind === 'index' || kind === 'id' || kind === 'date' || kind === 'status') {
      return false;
    }
    if (rows.length === 0) return kind === 'number';
    let hasNumber = false;
    for (const r of rows) {
      const val = r[headers[colIdx]];
      if (val === null || val === undefined || val === '') continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        hasNumber = true;
      } else {
        return false;
      }
    }
    return hasNumber;
  });

  // Compute smart column widths
  const computedWidths = headers.map((header, colIdx) => {
    if (columnWidths[header]) return columnWidths[header];
    const kind = colKinds[colIdx];
    if (kind === 'index') return 6;

    const headerLen = header.length + 4;
    let maxDataLen = 0;
    const sampleLimit = Math.min(rows.length, 400);
    for (let i = 0; i < sampleLimit; i += 1) {
      const v = rows[i][header];
      if (v === null || v === undefined) continue;
      const lines = String(v).split(/\r?\n/);
      for (const line of lines) {
        if (line.length > maxDataLen) maxDataLen = line.length;
      }
    }

    const padded = Math.max(headerLen, maxDataLen + 3);
    if (kind === 'wrap') return Math.min(44, Math.max(22, padded));
    if (kind === 'status') return Math.min(22, Math.max(12, padded));
    if (kind === 'date') return Math.min(18, Math.max(13, padded));
    if (kind === 'id') return Math.min(24, Math.max(12, padded));
    if (kind === 'number') return Math.min(16, Math.max(11, padded));
    return Math.min(36, Math.max(12, padded));
  });

  ws.columns = headers.map((_, idx) => ({
    width: computedWidths[idx],
  }));

  // Row 1: Branded Title Banner
  ws.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = ws.getCell('A1');
  titleCell.value = title;
  titleCell.font = {
    name: FONT_NAME,
    size: 15,
    bold: true,
    color: { argb: EXCEL_COLORS.white },
  };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_COLORS.primaryDark },
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 32;

  // Row 2: Crisp Accent Stripe
  ws.mergeCells(`A2:${lastColLetter}2`);
  const stripeCell = ws.getCell('A2');
  stripeCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_COLORS.primaryAccent },
  };
  ws.getRow(2).height = 4;

  // Row 3: Export Metadata Bar
  ws.mergeCells(`A3:${lastColLetter}3`);
  const metaCell = ws.getCell('A3');
  const recordWord = rows.length === 1 ? 'record' : 'records';
  const defaultMeta = `Exported ${formatExportTimestamp()}  |  ${rows.length.toLocaleString()} ${recordWord}`;
  metaCell.value = subtitle ? `${subtitle}  |  ${defaultMeta}` : defaultMeta;
  metaCell.font = {
    name: FONT_NAME,
    size: 9.5,
    italic: true,
    color: { argb: EXCEL_COLORS.textMuted },
  };
  metaCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: EXCEL_COLORS.metaBg },
  };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  metaCell.border = {
    bottom: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
  };
  ws.getRow(3).height = 22;

  // Row 4: Column Header Row
  const headerRow = ws.getRow(4);
  headerRow.height = 28;
  headers.forEach((header, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = header;
    cell.font = {
      name: FONT_NAME,
      size: 10,
      bold: true,
      color: { argb: EXCEL_COLORS.white },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: EXCEL_COLORS.primaryDark },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: colAligns[idx],
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: EXCEL_COLORS.primaryDark } },
      bottom: { style: 'medium', color: { argb: EXCEL_COLORS.primaryAccent } },
      left: { style: 'thin', color: { argb: 'FF19728D' } },
      right: { style: 'thin', color: { argb: 'FF19728D' } },
    };
  });

  // AutoFilter on header row (keeps dropdowns available even with 0 rows)
  const filterEndRow = Math.max(4, 4 + rows.length);
  ws.autoFilter = `A4:${lastColLetter}${filterEndRow}`;

  // Data Rows (starting at row 5)
  rows.forEach((record, rIdx) => {
    const rowNumber = 5 + rIdx;
    const row = ws.getRow(rowNumber);
    const isAlt = rIdx % 2 === 1;
    const rawValues: unknown[] = [];

    headers.forEach((header, cIdx) => {
      const kind = colKinds[cIdx];
      const rawVal = record[header];
      rawValues.push(rawVal);

      const cell = row.getCell(cIdx + 1);
      cell.value = sanitizeCellValue(rawVal, kind);

      const statusPalette = kind === 'status' ? getStatusColors(rawVal) : null;

      cell.font = {
        name: FONT_NAME,
        size: 9.5,
        bold: kind === 'status' && Boolean(statusPalette),
        color: {
          argb: statusPalette
            ? statusPalette.fg
            : kind === 'index'
              ? EXCEL_COLORS.textMuted
              : EXCEL_COLORS.textDark,
        },
      };

      if (statusPalette) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: statusPalette.bg },
        };
      } else if (isAlt) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: EXCEL_COLORS.zebraRow },
        };
      } else {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: EXCEL_COLORS.white },
        };
      }

      cell.alignment = {
        vertical: 'middle',
        horizontal: colAligns[cIdx],
        wrapText: kind === 'wrap',
      };

      if (kind === 'id') {
        cell.numFmt = '@';
      } else if (kind === 'number' && typeof cell.value === 'number') {
        cell.numFmt = '#,##0';
      } else if (kind === 'index' && typeof cell.value === 'number') {
        cell.numFmt = '0';
      }

      cell.border = thinBorder(EXCEL_COLORS.borderLight);
    });

    row.height = estimateRowHeight(rawValues, computedWidths, colKinds);
  });

  // Empty-state message row if no records
  if (rows.length === 0) {
    ws.mergeCells(`A5:${lastColLetter}5`);
    const emptyCell = ws.getCell('A5');
    emptyCell.value = 'No records available to export.';
    emptyCell.font = {
      name: FONT_NAME,
      size: 10,
      italic: true,
      color: { argb: EXCEL_COLORS.textMuted },
    };
    emptyCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: EXCEL_COLORS.white },
    };
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    emptyCell.border = thinBorder(EXCEL_COLORS.borderLight);
    ws.getRow(5).height = 28;
  }

  // Optional formula-driven Totals row for summary/report sheets
  if (includeTotalsRow && rows.length > 0 && numericCols.some(Boolean)) {
    const totalRowIdx = 5 + rows.length;
    const totalRow = ws.getRow(totalRowIdx);
    totalRow.height = 25;
    let labelPlaced = false;

    headers.forEach((_, cIdx) => {
      const cell = totalRow.getCell(cIdx + 1);
      const colLetter = excelColumnLetter(cIdx + 1);

      if (numericCols[cIdx]) {
        cell.value = {
          formula: `SUM(${colLetter}5:${colLetter}${4 + rows.length})`,
        };
        cell.numFmt = '#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (!labelPlaced && colKinds[cIdx] !== 'index') {
        cell.value = totalsLabel;
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
        labelPlaced = true;
      } else {
        cell.value = '';
        cell.alignment = { vertical: 'middle', horizontal: colAligns[cIdx] };
      }

      cell.font = {
        name: FONT_NAME,
        size: 10,
        bold: true,
        color: { argb: EXCEL_COLORS.primaryDark },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: EXCEL_COLORS.primaryLight },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: EXCEL_COLORS.borderStrong } },
        bottom: { style: 'double', color: { argb: EXCEL_COLORS.borderStrong } },
        left: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
        right: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
      };
    });
  }

  // Repeating print header row + clean footer
  ws.pageSetup.printTitlesRow = '1:4';
  ws.headerFooter.oddFooter = `&LPOS Operations Workspace&C${title}&RPage &P of &N`;

  return ws;
}

export interface SummaryWorkbookMeta {
  title: string;
  sheets: Array<{
    name: string;
    description: string;
    rowCount: number;
    tabColor?: string;
  }>;
  kpiCards: Array<{
    label: string;
    formula?: string;
    value: number;
    hint?: string;
  }>;
  breakdowns: Array<{
    heading: string;
    rows: Array<{ label: string; formula?: string; value: number; tone?: 'green' | 'orange' | 'red' | 'blue' }>;
  }>;
}

export function addExecutiveSummarySheet(
  wb: ExcelJS.Workbook,
  meta: SummaryWorkbookMeta
): ExcelJS.Worksheet {
  const ws = wb.addWorksheet('Summary', {
    properties: {
      tabColor: { argb: EXCEL_COLORS.primaryAccent },
      defaultRowHeight: 20,
    },
    views: [{ showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.4, right: 0.4, top: 0.45, bottom: 0.45, header: 0.25, footer: 0.25 },
    },
  });

  // 8-column balanced canvas
  ws.columns = [
    { width: 3 },  // A margin
    { width: 25 }, // B
    { width: 16 }, // C
    { width: 25 }, // D
    { width: 16 }, // E
    { width: 25 }, // F
    { width: 16 }, // G
    { width: 3 },  // H margin
  ];

  // Top Banner
  ws.mergeCells('B2:G2');
  const titleCell = ws.getCell('B2');
  titleCell.value = meta.title;
  titleCell.font = { name: FONT_NAME, size: 18, bold: true, color: { argb: EXCEL_COLORS.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.primaryDark } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 40;

  ws.mergeCells('B3:G3');
  const accentCell = ws.getCell('B3');
  accentCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.primaryAccent } };
  ws.getRow(3).height = 5;

  ws.mergeCells('B4:G4');
  const subCell = ws.getCell('B4');
  subCell.value = `Executive Operations Report  |  Generated ${formatExportTimestamp()}  |  Live formula totals linked to data sheets`;
  subCell.font = { name: FONT_NAME, size: 9.5, italic: true, color: { argb: EXCEL_COLORS.textMuted } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.metaBg } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  subCell.border = { bottom: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } } };
  ws.getRow(4).height = 22;

  ws.getRow(5).height = 12;

  // Section Header: Key Metrics
  ws.mergeCells('B6:G6');
  const kpiHead = ws.getCell('B6');
  kpiHead.value = 'KEY METRICS OVERVIEW';
  kpiHead.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: EXCEL_COLORS.primaryDark } };
  kpiHead.border = { bottom: { style: 'medium', color: { argb: EXCEL_COLORS.primaryAccent } } };
  ws.getRow(6).height = 20;
  ws.getRow(7).height = 8;

  // KPI Grid (3 cards per row across B:C, D:E, F:G)
  let r = 8;
  const colPairs: Array<[string, string]> = [
    ['B', 'C'],
    ['D', 'E'],
    ['F', 'G'],
  ];

  for (let i = 0; i < meta.kpiCards.length; i += 3) {
    ws.getRow(r).height = 19;
    ws.getRow(r + 1).height = 30;
    ws.getRow(r + 2).height = 17;
    ws.getRow(r + 3).height = 10;

    for (let j = 0; j < 3; j += 1) {
      const card = meta.kpiCards[i + j];
      if (!card) continue;
      const [c1, c2] = colPairs[j];

      ws.mergeCells(`${c1}${r}:${c2}${r}`);
      ws.mergeCells(`${c1}${r + 1}:${c2}${r + 1}`);
      ws.mergeCells(`${c1}${r + 2}:${c2}${r + 2}`);

      const labelCell = ws.getCell(`${c1}${r}`);
      labelCell.value = card.label.toUpperCase();
      labelCell.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: EXCEL_COLORS.textMuted } };
      labelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.primaryLight } };
      labelCell.alignment = { vertical: 'bottom', horizontal: 'left', indent: 1 };
      labelCell.border = {
        top: { style: 'medium', color: { argb: EXCEL_COLORS.primaryAccent } },
        left: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
        right: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
      };

      const valCell = ws.getCell(`${c1}${r + 1}`);
      valCell.value = card.formula
        ? { formula: card.formula, result: card.value }
        : card.value;
      valCell.numFmt = '#,##0';
      valCell.font = { name: FONT_NAME, size: 20, bold: true, color: { argb: EXCEL_COLORS.primaryDark } };
      valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.white } };
      valCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      valCell.border = {
        left: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
        right: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
      };

      const hintCell = ws.getCell(`${c1}${r + 2}`);
      hintCell.value = card.hint ?? '';
      hintCell.font = { name: FONT_NAME, size: 8.5, italic: true, color: { argb: EXCEL_COLORS.textMuted } };
      hintCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.white } };
      hintCell.alignment = { vertical: 'top', horizontal: 'left', indent: 1 };
      hintCell.border = {
        bottom: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
        left: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
        right: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
      };
    }

    r += 4;
  }

  // Breakdown Tables side-by-side (max 3 per row)
  if (meta.breakdowns.length > 0) {
    ws.getRow(r).height = 6;
    r += 1;
    ws.mergeCells(`B${r}:G${r}`);
    const bdTitle = ws.getCell(`B${r}`);
    bdTitle.value = 'STATUS BREAKDOWNS';
    bdTitle.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: EXCEL_COLORS.primaryDark } };
    bdTitle.border = { bottom: { style: 'medium', color: { argb: EXCEL_COLORS.primaryAccent } } };
    ws.getRow(r).height = 20;
    r += 2;

    const maxRows = Math.max(...meta.breakdowns.map((b) => b.rows.length));
    for (let j = 0; j < Math.min(3, meta.breakdowns.length); j += 1) {
      const bd = meta.breakdowns[j];
      const [c1, c2] = colPairs[j];

      ws.mergeCells(`${c1}${r}:${c2}${r}`);
      const hCell = ws.getCell(`${c1}${r}`);
      hCell.value = bd.heading;
      hCell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: EXCEL_COLORS.white } };
      hCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.primaryDark } };
      hCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      hCell.border = thinBorder(EXCEL_COLORS.primaryDark);
      ws.getRow(r).height = 22;

      bd.rows.forEach((item, idx) => {
        const rr = r + 1 + idx;
        ws.getRow(rr).height = 20;
        const lCell = ws.getCell(`${c1}${rr}`);
        const vCell = ws.getCell(`${c2}${rr}`);

        const toneBg =
          item.tone === 'green'
            ? EXCEL_COLORS.greenBg
            : item.tone === 'orange'
              ? EXCEL_COLORS.orangeBg
              : item.tone === 'red'
                ? EXCEL_COLORS.redBg
                : item.tone === 'blue'
                  ? EXCEL_COLORS.blueBg
                  : idx % 2 === 1
                    ? EXCEL_COLORS.zebraRow
                    : EXCEL_COLORS.white;
        const toneFg =
          item.tone === 'green'
            ? EXCEL_COLORS.greenText
            : item.tone === 'orange'
              ? EXCEL_COLORS.orangeText
              : item.tone === 'red'
                ? EXCEL_COLORS.redText
                : item.tone === 'blue'
                  ? EXCEL_COLORS.blueText
                  : EXCEL_COLORS.textDark;

        lCell.value = item.label;
        lCell.font = { name: FONT_NAME, size: 9.5, bold: Boolean(item.tone), color: { argb: toneFg } };
        lCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: toneBg } };
        lCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        lCell.border = thinBorder(EXCEL_COLORS.borderLight);

        vCell.value = item.formula
          ? { formula: item.formula, result: item.value }
          : item.value;
        vCell.numFmt = '#,##0';
        vCell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: toneFg } };
        vCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: toneBg } };
        vCell.alignment = { vertical: 'middle', horizontal: 'right' };
        vCell.border = thinBorder(EXCEL_COLORS.borderLight);
      });
    }

    r += maxRows + 2;
  }

  // Workbook Sheet Directory
  ws.mergeCells(`B${r}:G${r}`);
  const dirTitle = ws.getCell(`B${r}`);
  dirTitle.value = 'WORKBOOK CONTENTS';
  dirTitle.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: EXCEL_COLORS.primaryDark } };
  dirTitle.border = { bottom: { style: 'medium', color: { argb: EXCEL_COLORS.primaryAccent } } };
  ws.getRow(r).height = 20;
  r += 1;

  // Directory table header
  ws.getRow(r).height = 22;
  const sheetColHead = ws.getCell(`B${r}`);
  sheetColHead.value = 'Sheet Tab';
  ws.mergeCells(`C${r}:F${r}`);
  const descColHead = ws.getCell(`C${r}`);
  descColHead.value = 'Description';
  const countColHead = ws.getCell(`G${r}`);
  countColHead.value = 'Records';

  [sheetColHead, descColHead, countColHead].forEach((cell, idx) => {
    cell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: EXCEL_COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.primaryDark } };
    cell.alignment = { vertical: 'middle', horizontal: idx === 2 ? 'right' : 'left', indent: idx === 2 ? 0 : 1 };
    cell.border = thinBorder(EXCEL_COLORS.primaryDark);
  });
  r += 1;

  meta.sheets.forEach((s, idx) => {
    ws.getRow(r).height = 20;
    const isAlt = idx % 2 === 1;
    const bg = isAlt ? EXCEL_COLORS.zebraRow : EXCEL_COLORS.white;

    const nameCell = ws.getCell(`B${r}`);
    // Clickable internal hyperlink jumping directly to the sheet tab
    const safeTarget = sanitizeWorksheetName(s.name).replace(/'/g, "''");
    nameCell.value = {
      text: s.name,
      hyperlink: `#'${safeTarget}'!A1`,
    };
    nameCell.font = {
      name: FONT_NAME,
      size: 9.5,
      bold: true,
      underline: true,
      color: { argb: EXCEL_COLORS.primaryDark },
    };
    nameCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    nameCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    nameCell.border = thinBorder(EXCEL_COLORS.borderLight);

    ws.mergeCells(`C${r}:F${r}`);
    const descCell = ws.getCell(`C${r}`);
    descCell.value = s.description;
    descCell.font = { name: FONT_NAME, size: 9.5, color: { argb: EXCEL_COLORS.textDark } };
    descCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    descCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    descCell.border = thinBorder(EXCEL_COLORS.borderLight);

    const cntCell = ws.getCell(`G${r}`);
    cntCell.value = s.rowCount;
    cntCell.numFmt = '#,##0';
    cntCell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: EXCEL_COLORS.textDark } };
    cntCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cntCell.alignment = { vertical: 'middle', horizontal: 'right' };
    cntCell.border = thinBorder(EXCEL_COLORS.borderLight);

    r += 1;
  });

  ws.headerFooter.oddFooter = '&LPOS Operations Workspace&CExecutive Summary&RPage &P of &N';
  return ws;
}

export async function downloadStyledWorkbook(
  wb: ExcelJS.Workbook,
  filename: string
): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
