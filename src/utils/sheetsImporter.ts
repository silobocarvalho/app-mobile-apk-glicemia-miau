import {
  buildDedupeKey,
  CsvImportPreview,
  DiscoveredPreset,
  InvalidCsvRow,
  ReadingInput,
} from '@/types/models';
import { parseFlexibleDate, parseFlexibleTime } from '@/utils/dateTime';
import { normalizeMedicationKey, parseMedicationCell } from '@/utils/medicationUtils';

function detectDelimiter(csvText: string): ',' | ';' {
  let commaCount = 0;
  let semicolonCount = 0;
  let inQuotes = false;

  const limit = Math.min(csvText.length, 2000);
  for (let i = 0; i < limit; i++) {
    const ch = csvText[i];
    if (ch === '"') {
      if (inQuotes && csvText[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (inQuotes) continue;
    if (ch === ',') commaCount++;
    else if (ch === ';') semicolonCount++;
    else if (ch === '\n' && (commaCount > 0 || semicolonCount > 0)) break;
  }

  return semicolonCount > commaCount ? ';' : ',';
}

/**
 * RFC-4180 CSV parser supporting quoted multiline cells, escaped quotes,
 * CRLF/LF line endings, UTF-8 BOM, and comma/semicolon auto-detection.
 */
export function parseCsvRows(csvText: string, delimiter?: ',' | ';'): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const sep = delimiter ?? detectDelimiter(cleaned);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (next === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

interface ExtraColumn {
  index: number;
  header: string;
  kind: 'count' | 'boolean' | 'free';
  shortLabel: string;
}

interface ColumnMap {
  date: number;
  period: number | null;
  time: number;
  glucose: number;
  medications: number;
  numericMeansInsulin: boolean;
  extraColumns: ExtraColumn[];
}

function normalizeHeader(cell: string): string {
  return cell
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const DEFAULT_COLUMNS: ColumnMap = {
  date: 0,
  period: null,
  time: 1,
  glucose: 2,
  medications: 3,
  numericMeansInsulin: false,
  extraColumns: [{ index: 4, header: 'Observações', kind: 'free', shortLabel: '' }],
};

function classifyExtraColumn(headerRaw: string): { kind: ExtraColumn['kind']; shortLabel: string } {
  const h = normalizeHeader(headerRaw);
  if (!h || h.includes('obs') || h.includes('nota') || h.includes('note') || h.includes('coment')) {
    return { kind: 'free', shortLabel: '' };
  }
  if (h.includes('furo')) {
    return { kind: 'count', shortLabel: 'Furos' };
  }
  if (h.includes('fita') || h.includes('tira')) {
    return { kind: 'count', shortLabel: 'Fitas' };
  }
  if (h.includes('gota')) {
    return { kind: 'count', shortLabel: 'Gotas' };
  }
  if (h.includes('lancetador')) {
    return { kind: 'boolean', shortLabel: 'Ag. lancetador' };
  }
  if (h.includes('agulha') && h.includes('insulina')) {
    return { kind: 'boolean', shortLabel: 'Ag. insulina' };
  }
  if (h.includes('agulha')) {
    return { kind: 'boolean', shortLabel: 'Agulha trocada' };
  }
  return { kind: 'free', shortLabel: '' };
}

function detectHeaderMapping(firstRow: string[]): ColumnMap | null {
  const normalized = firstRow.map(normalizeHeader);

  const hasHeaderKeyword = normalized.some((h) =>
    ['data', 'date', 'horario', 'hora', 'glicemia', 'glucose', 'manha', 'dose'].some((kw) =>
      h.includes(kw)
    )
  );
  if (!hasHeaderKeyword) return null;

  const findIndex = (keywords: string[]): number =>
    normalized.findIndex((h) => h.length > 0 && keywords.some((kw) => h.includes(kw)));

  const dateIdx = findIndex(['data', 'date']);
  const periodIdx = findIndex(['manha', 'noite', 'periodo']);
  const timeIdx = findIndex(['horario', 'hora', 'time']);
  const glucoseIdx = findIndex(['glicemia', 'glucose', 'mg/dl', 'valor']);
  const medIdx = normalized.findIndex(
    (h) =>
      h.length > 0 &&
      !h.includes('agulha') &&
      !h.includes('fita') &&
      !h.includes('tira') &&
      ['medicac', 'medicament', 'remed', 'dose', 'insulina'].some((kw) => h.includes(kw))
  );

  // Column 0 is always Date when header cell 0 is left blank (common in Google Sheets exports)
  const resolvedDate = dateIdx >= 0 ? dateIdx : 0;
  const resolvedPeriod = periodIdx >= 0 ? periodIdx : null;
  const resolvedTime = timeIdx >= 0 ? timeIdx : 1;
  const resolvedGlucose = glucoseIdx >= 0 ? glucoseIdx : 2;
  const resolvedMeds = medIdx >= 0 ? medIdx : 3;

  const coreIndices = new Set<number>([
    resolvedDate,
    resolvedTime,
    resolvedGlucose,
    resolvedMeds,
  ]);
  if (resolvedPeriod !== null) coreIndices.add(resolvedPeriod);

  const extraColumns: ExtraColumn[] = [];
  for (let idx = 0; idx < firstRow.length; idx++) {
    if (coreIndices.has(idx)) continue;
    const rawHeader = (firstRow[idx] ?? '').trim();
    const { kind, shortLabel } = classifyExtraColumn(rawHeader);
    extraColumns.push({ index: idx, header: rawHeader, kind, shortLabel });
  }

  const medHeader = normalized[resolvedMeds] ?? '';
  const numericMeansInsulin = medHeader.includes('insulina') || medHeader.includes('dose');

  return {
    date: resolvedDate,
    period: resolvedPeriod,
    time: resolvedTime,
    glucose: resolvedGlucose,
    medications: resolvedMeds,
    numericMeansInsulin,
    extraColumns,
  };
}

interface ParsedGlucose {
  value: number | null;
  extraNote: string | null;
  skipAsEmpty: boolean;
}

function parseGlucoseCell(raw: string, rowHasOtherData: boolean): ParsedGlucose {
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '-' || cleaned.toLowerCase() === 'pulou') {
    return { value: null, extraNote: null, skipAsEmpty: true };
  }

  // Summary average left in a date row with no period/time/meds (e.g. "282,375")
  if (!rowHasOtherData && /^\d+[.,]\d{3}$/.test(cleaned)) {
    return { value: null, extraNote: null, skipAsEmpty: true };
  }

  // Numeric value with trailing note, e.g. "158 com freestyle"
  const match = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(cleaned.replace(/mg\/dl/i, '').trim());
  if (!match) {
    return { value: null, extraNote: null, skipAsEmpty: false };
  }

  const num = Number.parseFloat(match[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0 || num > 1500) {
    return { value: null, extraNote: null, skipAsEmpty: false };
  }

  const remainder = match[2].trim();
  return {
    value: Math.round(num),
    extraNote: remainder.length > 0 && remainder !== '-' ? remainder : null,
    skipAsEmpty: false,
  };
}

function inferDefaultTime(rawPeriod: string): string {
  const p = normalizeHeader(rawPeriod);
  if (p.includes('manha')) return '08:00';
  if (p.includes('noite')) return '19:00';
  return '12:00';
}

function formatExtraColumnsToNotes(row: string[], extraColumns: ExtraColumn[]): {
  freeNotes: string[];
  metricNotes: string[];
} {
  const freeNotes: string[] = [];
  const metricNotes: string[] = [];

  for (const col of extraColumns) {
    const raw = (row[col.index] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw || raw === '-') continue;

    if (col.kind === 'count' && /^\d{1,2}$/.test(raw)) {
      metricNotes.push(`${col.shortLabel}: ${raw}`);
      continue;
    }

    if (col.kind === 'boolean') {
      const norm = normalizeHeader(raw);
      if (norm === 'sim' || norm === 'nao' || norm === 's' || norm === 'n') {
        const pretty = norm === 'sim' || norm === 's' ? 'Sim' : 'Não';
        metricNotes.push(`${col.shortLabel}: ${pretty}`);
        continue;
      }
    }

    // Anything that isn't a plain metric (or is an unnamed/obs column) goes straight in as a note
    freeNotes.push(raw);
  }

  // Also include any overflow columns beyond the header length (defensive for irregular rows)
  const maxHeaderIndex = extraColumns.reduce((m, c) => Math.max(m, c.index), -1);
  if (row.length > maxHeaderIndex + 1 && maxHeaderIndex >= 0) {
    for (let idx = maxHeaderIndex + 1; idx < row.length; idx++) {
      const raw = (row[idx] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (raw && raw !== '-') {
        freeNotes.push(raw);
      }
    }
  }

  return { freeNotes, metricNotes };
}

function deduplicateNotes(parts: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = normalizeHeader(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out.join(' · ');
}

/**
 * Parses an exported Google Sheets CSV for Miau's glucose log.
 * Supports:
 * - Simple 5-column exports (with or without headers)
 * - Full multi-column spreadsheets (moving all extra columns/metrics into Observações)
 */
export function parseGoogleSheetsCsv(
  csvText: string,
  existingKeys: Set<string> = new Set()
): CsvImportPreview {
  const rows = parseCsvRows(csvText);
  const validReadings: ReadingInput[] = [];
  const invalidRows: InvalidCsvRow[] = [];
  const seenKeys = new Set<string>(existingKeys);
  const presetsMap = new Map<string, DiscoveredPreset>();

  let skippedEmptyRows = 0;
  let duplicateRows = 0;

  if (rows.length === 0) {
    return { validReadings, skippedEmptyRows, duplicateRows, invalidRows, discoveredPresets: [] };
  }

  const headerMap = detectHeaderMapping(rows[0]);
  const cols = headerMap ?? DEFAULT_COLUMNS;
  const startIndex = headerMap ? 1 : 0;

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const lineNumber = i + 1;

    const rawDate = (row[cols.date] ?? '').trim();
    const rawPeriod = cols.period !== null ? (row[cols.period] ?? '').trim() : '';
    const rawTime = (row[cols.time] ?? '').trim();
    const rawGlucose = (row[cols.glucose] ?? '').trim();
    const rawMedications = (row[cols.medications] ?? '').trim();

    // Skip subtitle/summary rows without a date (e.g., ",media de 240g por dia")
    if (!rawDate) {
      skippedEmptyRows++;
      continue;
    }

    const rowHasOtherData = Boolean(
      (rawTime && rawTime !== '-') ||
        (rawMedications && rawMedications !== '-')
    );

    const parsedGlucose = parseGlucoseCell(rawGlucose, rowHasOtherData);
    if (parsedGlucose.skipAsEmpty) {
      skippedEmptyRows++;
      continue;
    }

    const parsedDate = parseFlexibleDate(rawDate);
    if (!parsedDate) {
      invalidRows.push({
        line: lineNumber,
        reason: `Data inválida: "${rawDate || '(vazia)'}"`,
      });
      continue;
    }

    if (parsedGlucose.value === null) {
      invalidRows.push({
        line: lineNumber,
        reason: `Glicemia inválida: "${rawGlucose || '(vazia)'}"`,
      });
      continue;
    }

    const parsedTime = parseFlexibleTime(rawTime) ?? inferDefaultTime(rawPeriod);
    const dedupeKey = buildDedupeKey(parsedDate, parsedTime, parsedGlucose.value);
    if (seenKeys.has(dedupeKey)) {
      duplicateRows++;
      continue;
    }
    seenKeys.add(dedupeKey);

    const { medications, extraNotes: medExtraNotes } = parseMedicationCell(rawMedications, {
      numericMeansInsulin: cols.numericMeansInsulin,
    });

    for (const med of medications) {
      const key = normalizeMedicationKey(med.name);
      if (key && !presetsMap.has(key)) {
        presetsMap.set(key, { name: med.name, defaultDose: med.dose });
      }
    }

    const { freeNotes, metricNotes } = formatExtraColumnsToNotes(row, cols.extraColumns);
    const noteParts: string[] = [];
    if (parsedGlucose.extraNote) noteParts.push(parsedGlucose.extraNote);
    noteParts.push(...medExtraNotes, ...freeNotes, ...metricNotes);

    validReadings.push({
      date: parsedDate,
      time: parsedTime,
      glucoseMgDl: parsedGlucose.value,
      medications,
      notes: deduplicateNotes(noteParts),
    });
  }

  return {
    validReadings,
    skippedEmptyRows,
    duplicateRows,
    invalidRows,
    discoveredPresets: Array.from(presetsMap.values()),
  };
}
