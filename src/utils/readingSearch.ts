import { Reading } from '@/types/models';
import { formatDateHeadingPtBr, formatDateShortPtBr } from '@/utils/dateTime';
import { formatMedicationItem } from '@/utils/medicationUtils';

/**
 * Normalizes text for accent-insensitive, case-insensitive, comma/dot decimal search.
 * Example: "0,7 corpos cetônicos" -> "0.7 corpos cetonicos"
 */
export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a query into searchable tokens while keeping decimal numbers (e.g. "0.7")
 * and dates (e.g. "18/12") intact.
 */
export function tokenizeQuery(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];

  return normalized
    .split(/[^a-z0-9./:-]+/i)
    .map((token) => token.replace(/^[./:-]+|[./:-]+$/g, ''))
    .filter((token) => token.length > 0);
}

/**
 * Splits searchable text into clean words while preserving decimals and dates.
 */
function extractWords(normalizedText: string): string[] {
  return normalizedText
    .split(/[^a-z0-9./:-]+/i)
    .map((w) => w.replace(/^[./:-]+|[./:-]+$/g, ''))
    .filter((w) => w.length > 0);
}

function isNumericOrDateToken(token: string): boolean {
  return /^[\d./:-]+$/.test(token);
}

/**
 * Iterative Levenshtein edit distance for typo and similar-word matching.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const charA = a[i - 1];
    for (let j = 1; j <= b.length; j++) {
      const cost = charA === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[b.length];
}

function matchNumericToken(
  token: string,
  normalizedHaystack: string,
  haystackWords: string[]
): { matched: boolean; score: number } {
  if (haystackWords.includes(token)) {
    return { matched: true, score: 3 };
  }
  // Exact decimal match or prefix boundary for unit-attached numbers (e.g. "2.5" matching "2.5mg")
  const escaped = token.replace(/\./g, '\\.');
  const boundaryRegex = new RegExp(`(?:^|[^0-9.])${escaped}(?:[^0-9.]|$)`);
  if (boundaryRegex.test(normalizedHaystack)) {
    return { matched: true, score: 2.5 };
  }
  // Allow substring match for dates or longer numbers (e.g. "18" inside "18/12/2026")
  if (normalizedHaystack.includes(token) && token.length >= 2 && !token.includes('.')) {
    return { matched: true, score: 1.5 };
  }
  return { matched: false, score: 0 };
}

function tokenMatchesHaystack(
  token: string,
  normalizedHaystack: string,
  haystackWords: string[]
): { matched: boolean; score: number } {
  if (isNumericOrDateToken(token)) {
    return matchNumericToken(token, normalizedHaystack, haystackWords);
  }

  if (haystackWords.includes(token)) {
    return { matched: true, score: 3 };
  }

  if (normalizedHaystack.includes(token)) {
    return { matched: true, score: 2.5 };
  }

  if (token.length < 4) {
    return { matched: false, score: 0 };
  }

  const maxDistance = token.length >= 7 ? 2 : 1;

  for (const word of haystackWords) {
    if (isNumericOrDateToken(word) || word.length < 3) continue;

    // Prefix stem overlap for singular/plural/gender variations (e.g. "cetonico" / "cetonicos")
    if (token.length >= 5 && word.length >= 5 && token.slice(0, 5) === word.slice(0, 5)) {
      return { matched: true, score: 1.5 };
    }

    if (Math.abs(word.length - token.length) > maxDistance) continue;

    const distance = levenshteinDistance(token, word);
    if (distance <= maxDistance) {
      return { matched: true, score: Math.max(1, 2.2 - distance * 0.5) };
    }
  }

  return { matched: false, score: 0 };
}

/**
 * Builds the searchable string combining glucose value, notes, medications, date and time.
 */
export function buildReadingSearchableText(reading: Reading): string {
  const medParts = reading.medications.flatMap((m) => [
    m.name,
    m.dose,
    formatMedicationItem(m),
  ]);

  return [
    String(reading.glucoseMgDl),
    `${reading.glucoseMgDl} mg/dl`,
    reading.notes,
    ...medParts,
    formatDateShortPtBr(reading.date),
    formatDateHeadingPtBr(reading.date),
    reading.date,
    reading.time,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Filters readings matching ALL tokens in the query (order-independent, accent-insensitive,
 * comma/dot decimal normalized, and typo-tolerant for similar words).
 * Preserves newest-first chronological ordering so SectionList date groups stay intact.
 */
export function searchReadings(readings: Reading[], query: string): Reading[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return readings;

  return readings.filter((reading) => {
    const normalized = normalizeSearchText(buildReadingSearchableText(reading));
    const words = extractWords(normalized);

    return tokens.every((token) => tokenMatchesHaystack(token, normalized, words).matched);
  });
}
