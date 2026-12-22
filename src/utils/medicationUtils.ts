import { MedicationEntry } from '@/types/models';
import { generateId } from '@/utils/uuid';

const CANONICAL_NAMES: Record<string, string> = {
  insulina: 'Insulina',
  dapa: 'Dapa',
  dapagliflozina: 'Dapagliflozina',
  antifungico: 'Antifúngico',
  'antifúngico': 'Antifúngico',
  antibiotico: 'Antibiótico',
  'antibiótico': 'Antibiótico',
  antiemetico: 'Antiemético',
  'antiemético': 'Antiemético',
  gabapentina: 'Gabapentina',
  meloxicam: 'Meloxicam',
};

const KNOWN_MED_KEYWORDS = [
  'insulina',
  'dapa',
  'dapagliflozina',
  'antifungico',
  'antibiotico',
  'antiemetico',
  'gabapentina',
  'meloxicam',
  'glargina',
  'nph',
  'lantus',
  'caninsulin',
  'prozinc',
];

const CLINICAL_NOTE_KEYWORDS = [
  'corpos cetonicos',
  'cetona',
  'cetonicos',
  'sache',
  'racao',
  'frango',
  'comeu',
  'trocado',
  'trocada',
  'jejum',
  'fita',
  'tira',
  'agulha',
  'peso',
];

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeMedicationKey(name: string): string {
  return stripAccents(name.trim().toLowerCase()).replace(/\s+/g, ' ');
}

export function normalizeMedicationName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  const unaccented = stripAccents(lower);
  if (CANONICAL_NAMES[lower]) return CANONICAL_NAMES[lower];
  if (CANONICAL_NAMES[unaccented]) return CANONICAL_NAMES[unaccented];

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function isInsulinMedication(name: string): boolean {
  return normalizeMedicationKey(name).includes('insulina');
}

/**
 * Extracts a numeric insulin dose from free-text dose strings like "1.5 UI" or "1,25".
 */
export function parseInsulinDoseNumber(dose: string): number | null {
  const match = /(\d+(?:[.,]\d+)?)/.exec(dose.trim());
  if (!match) return null;
  const parsed = Number.parseFloat(match[1].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatInsulinDose(value: number): string {
  const clamped = Math.max(0, Math.round(value * 100) / 100);
  if (Number.isInteger(clamped)) {
    return `${clamped.toFixed(1)} UI`;
  }
  const fixed = clamped.toFixed(2).replace(/0$/, '');
  return `${fixed} UI`;
}

function hasKnownMedicationKeyword(text: string): boolean {
  const key = normalizeMedicationKey(text);
  return KNOWN_MED_KEYWORDS.some((kw) => key.includes(kw));
}

function looksLikeNoteNotMedication(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  // Starts with a timestamp like "12:30 247"
  if (/^\d{1,2}:\d{2}\b/.test(trimmed)) return true;

  // Contains clinical/feeding note keywords and no known medication keyword
  const key = normalizeMedicationKey(trimmed);
  if (
    CLINICAL_NOTE_KEYWORDS.some((kw) => key.includes(kw)) &&
    !hasKnownMedicationKeyword(trimmed)
  ) {
    return true;
  }

  // Long phrase (3+ words) with no known medication or dose unit
  const words = trimmed.split(/\s+/);
  const hasDoseUnit = /\b\d+(?:[.,]\d+)?\s*(?:ui|u\.i\.?|mg|mcg|g|ml|gotas?|cp|comp|caps?)\b/i.test(
    trimmed
  );
  if (words.length >= 3 && !hasKnownMedicationKeyword(trimmed) && !hasDoseUnit) {
    return true;
  }

  return false;
}

/**
 * Parses a single medication segment from a spreadsheet cell, e.g.:
 * - "1.5 UI insulina"   -> { name: "Insulina", dose: "1.5 UI" }
 * - "1UI insulina"      -> { name: "Insulina", dose: "1.0 UI" }
 * - "0.25mg meloxicam"  -> { name: "Meloxicam", dose: "0.25mg" }
 * - "dapa 2,5mg"        -> { name: "Dapa", dose: "2,5mg" }
 * - "dapa 5mg"          -> { name: "Dapa", dose: "5mg" }
 * - "antifungico"       -> { name: "Antifúngico", dose: "" }
 */
export function parseMedicationSegment(segment: string): MedicationEntry | null {
  const cleaned = segment
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.;,]+$/, '')
    .trim();
  if (!cleaned || cleaned === '-') return null;

  // Pattern 1: dose first (supports optional space between number and unit, e.g. "1UI insulina", "0.25mg meloxicam")
  const doseFirst =
    /^(\d+(?:[.,]\d+)?\s*(?:ui|u\.i\.?|mg|mcg|g|ml|mL|gotas?|cp|comp|caps?))\s+(.+)$/i.exec(
      cleaned
    );
  if (doseFirst) {
    const rawDose = doseFirst[1].trim();
    const rawName = doseFirst[2].trim();
    const name = normalizeMedicationName(rawName);
    const dose = normalizeDose(rawDose, isInsulinMedication(name));
    if (name) {
      return { id: generateId(), name, dose };
    }
  }

  // Pattern 2: name first, trailing dose (e.g. "dapa 2,5mg", "insulina 1.5 UI", "omega 3 500mg")
  const doseLast =
    /^(.+?)\s+(\d+(?:[.,]\d+)?\s*(?:ui|u\.i\.?|mg|mcg|g|ml|mL|gotas?|cp|comp|caps?))$/i.exec(
      cleaned
    );
  if (doseLast) {
    const rawName = doseLast[1].trim();
    const rawDose = doseLast[2].trim();
    const name = normalizeMedicationName(rawName);
    const dose = normalizeDose(rawDose, isInsulinMedication(name));
    if (name) {
      return { id: generateId(), name, dose };
    }
  }

  // Pattern 3: name with bare trailing decimal (e.g. "insulina 1.5")
  const bareTrailingNumber = /^(insulina)\s+(\d+(?:[.,]\d+)?)$/i.exec(cleaned);
  if (bareTrailingNumber) {
    const name = normalizeMedicationName(bareTrailingNumber[1]);
    const dose = normalizeDose(bareTrailingNumber[2], true);
    return { id: generateId(), name, dose };
  }

  // Pattern 4: name only (e.g. "antifungico", "gabapentina", "dapa")
  return {
    id: generateId(),
    name: normalizeMedicationName(cleaned),
    dose: '',
  };
}

function normalizeDose(rawDose: string, isInsulin: boolean): string {
  const trimmed = rawDose.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';

  if (isInsulin) {
    const num = parseInsulinDoseNumber(trimmed);
    if (num !== null && /^(?:\d+(?:[.,]\d+)?)(?:\s*(?:ui|u\.i\.?))?$/i.test(trimmed)) {
      return formatInsulinDose(num);
    }
  }

  return trimmed.replace(/(\d)(ui|u\.i\.?)\b/gi, '$1 UI').replace(/\bui\b|\bu\.i\.?\b/gi, 'UI');
}

export interface ParsedMedicationCell {
  medications: MedicationEntry[];
  extraNotes: string[];
}

/**
 * Parses a spreadsheet medication/dose cell into structured MedicationEntry items
 * plus any stray clinical notes that were typed in the same column.
 */
export function parseMedicationCell(
  raw: string,
  options: { numericMeansInsulin?: boolean } = {}
): ParsedMedicationCell {
  const cleaned = (raw ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '-') {
    return { medications: [], extraNotes: [] };
  }

  // Plain numeric cell (e.g. "3", "3,5", "4", "0") in a "Dose insulina (UI)" column
  if (/^\d+(?:[.,]\d+)?$/.test(cleaned)) {
    const num = Number.parseFloat(cleaned.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) {
      return { medications: [], extraNotes: [] };
    }
    if (options.numericMeansInsulin) {
      return {
        medications: [{ id: generateId(), name: 'Insulina', dose: formatInsulinDose(num) }],
        extraNotes: [],
      };
    }
  }

  // Mixed medication + note separated by ". " (e.g. "dapa. 0.6 corpos cetônicos")
  const dotParts = cleaned.split(/\.\s+/);
  if (dotParts.length >= 2) {
    const first = dotParts[0].trim();
    const rest = dotParts.slice(1).join('. ').trim();
    if (hasKnownMedicationKeyword(first) && rest && looksLikeNoteNotMedication(rest)) {
      const firstParsed = parseMedicationCell(first, options);
      return {
        medications: firstParsed.medications,
        extraNotes: [...firstParsed.extraNotes, rest],
      };
    }
  }

  // Whole cell looks like a free-text note instead of a medication
  if (!cleaned.includes('+') && looksLikeNoteNotMedication(cleaned)) {
    return { medications: [], extraNotes: [cleaned] };
  }

  const medications: MedicationEntry[] = [];
  const extraNotes: string[] = [];

  for (const segment of cleaned.split('+')) {
    const trimmed = segment.trim();
    if (!trimmed || trimmed === '-') continue;

    if (looksLikeNoteNotMedication(trimmed)) {
      extraNotes.push(trimmed);
      continue;
    }

    const parsed = parseMedicationSegment(trimmed);
    if (parsed) medications.push(parsed);
  }

  return { medications, extraNotes };
}

/**
 * Splits a combined spreadsheet medication cell by "+" into distinct structured entries.
 */
export function parseMedicationString(raw: string): MedicationEntry[] {
  return parseMedicationCell(raw).medications;
}

/**
 * Removes empty medication boxes and trims values before saving.
 */
export function sanitizeMedications(entries: MedicationEntry[]): MedicationEntry[] {
  return entries
    .map((entry) => ({
      id: entry.id || generateId(),
      name: entry.name.trim(),
      dose: entry.dose.trim(),
    }))
    .filter((entry) => entry.name.length > 0);
}

/**
 * Clones medication entries with fresh IDs for repeating the last reading.
 */
export function cloneMedications(entries: MedicationEntry[]): MedicationEntry[] {
  return entries.map((entry) => ({
    id: generateId(),
    name: entry.name,
    dose: entry.dose,
  }));
}

export function formatMedicationItem(item: MedicationEntry): string {
  const name = item.name.trim();
  const dose = item.dose.trim();
  if (!dose) return name;
  return `${name} · ${dose}`;
}

export function formatMedicationsSummary(items: MedicationEntry[]): string {
  return items
    .filter((item) => item.name.trim().length > 0)
    .map((item) => {
      const name = item.name.trim();
      const dose = item.dose.trim();
      return dose ? `${name} (${dose})` : name;
    })
    .join(' + ');
}
