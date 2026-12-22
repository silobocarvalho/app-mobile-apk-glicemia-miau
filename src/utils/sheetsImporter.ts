import {
  buildDedupeKey,
  CsvImportPreview,
  DiscoveredPreset,
  InvalidCsvRow,
  ReadingInput,
} from '@/types/models';
import { parseFlexibleDate, parseFlexibleTime } from '@/utils/dateTime';
import { normalizeMedicationKey, parseMedicationString } from '@/utils/medicationUtils';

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

interface ColumnMap {
  date: number;
  time: number;
  glucose: number;
  medications: number;
  notes: number;
}

const DEFAULT_COLUMNS: ColumnMap = {
  date: 0,
  time: 1,
  glucose: 2,
  medications: 3,
  notes: 4,
};

function detectHeaderMapping(firstRow: string[]): ColumnMap | null {
  const normalized = firstRow.map((cell) =>
    cell
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  );

  const hasHeaderKeyword = normalized.some((h) =>
    ['data', 'date', 'hora', 'horario', 'time', 'glicemia', 'glucose'].some((kw) =>
      h.includes(kw)
    )
  );
  if (!hasHeaderKeyword) return null;

  const findIndex = (keywords: string[], fallback: number): number => {
    const idx = normalized.findIndex((h) => keywords.some((kw) => h.includes(kw)));
    return idx >= 0 ? idx : fallback;
  };

  return {
    date: findIndex(['data', 'date'], DEFAULT_COLUMNS.date),
    time: findIndex(['hora', 'horario', 'time'], DEFAULT_COLUMNS.time),
    glucose: findIndex(['glicem', 'glucose', 'mg/dl', 'valor'], DEFAULT_COLUMNS.glucose),
    medications: findIndex(['medic', 'insulina', 'dose', 'remed'], DEFAULT_COLUMNS.medications),
    notes: findIndex(['obs', 'nota', 'note', 'coment'], DEFAULT_COLUMNS.notes),
  };
}

function parseGlucoseValue(raw: string): number | null {
  const cleaned = raw.trim().replace(/mg\/dl/i, '').replace(',', '.').trim();
  if (!cleaned) return null;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 1500) return null;
  return Math.round(num);
}

/**
 * Parses an exported Google Sheets CSV for Miau's glucose log.
 * Handles both headerless exports (matching the user's sheet layout) and header exports.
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
    const rawTime = (row[cols.time] ?? '').trim();
    const rawGlucose = (row[cols.glucose] ?? '').trim();
    const rawMedications = (row[cols.medications] ?? '').trim();
    const rawNotes = (row[cols.notes] ?? '').trim();

    // Blank measurement lines (e.g., morning slots with only a date or completely empty)
    if (!rawTime && !rawGlucose && !rawMedications && !rawNotes) {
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

    const parsedGlucose = parseGlucoseValue(rawGlucose);
    if (parsedGlucose === null) {
      invalidRows.push({
        line: lineNumber,
        reason: `Glicemia inválida: "${rawGlucose || '(vazia)'}"`,
      });
      continue;
    }

    const parsedTime = parseFlexibleTime(rawTime) ?? '12:00';
    const dedupeKey = buildDedupeKey(parsedDate, parsedTime, parsedGlucose);
    if (seenKeys.has(dedupeKey)) {
      duplicateRows++;
      continue;
    }
    seenKeys.add(dedupeKey);

    const medications = parseMedicationString(rawMedications);
    for (const med of medications) {
      const key = normalizeMedicationKey(med.name);
      if (key && !presetsMap.has(key)) {
        presetsMap.set(key, { name: med.name, defaultDose: med.dose });
      }
    }

    validReadings.push({
      date: parsedDate,
      time: parsedTime,
      glucoseMgDl: parsedGlucose,
      medications,
      notes: rawNotes.replace(/[\r\n]+/g, ' ').trim(),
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
