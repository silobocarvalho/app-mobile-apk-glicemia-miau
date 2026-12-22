import { MedicationEntry, MedicationPreset, Reading } from '@/types/models';

export const BACKUP_FORMAT_VERSION = 1;
const DEFAULT_MAX_CHUNK_BYTES = 700_000; // safely below Firestore's 1 MiB doc limit

type CompactMedTuple = [name: string, dose: string] | [id: string, name: string, dose: string];

type CompactReadingTuple = [
  id: string,
  date: string,
  time: string,
  measuredAt: number,
  glucoseMgDl: number,
  medications: CompactMedTuple[],
  notes: string,
  createdAt: number,
  updatedAt: number,
  deletedAt: number | null,
];

type CompactPresetTuple = [
  id: string,
  name: string,
  defaultDose: string,
  active: 0 | 1,
  sortOrder: number,
  updatedAt: number,
  deletedAt: number | null,
];

interface CompactBackupPayload {
  v: number;
  t: number;
  r: CompactReadingTuple[];
  p: CompactPresetTuple[];
}

export interface CompactBackupDocument {
  id: string;
  version: number;
  createdAt: number;
  readingsCount: number;
  presetsCount: number;
  part: number;
  totalParts: number;
  payloadJson: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatBackupBaseId(timestampMs: number): string {
  const dt = new Date(timestampMs);
  return `backup-${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}_${pad2(
    dt.getHours()
  )}-${pad2(dt.getMinutes())}-${pad2(dt.getSeconds())}`;
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

function encodeReading(r: Reading): CompactReadingTuple {
  const meds: CompactMedTuple[] = r.medications.map((m) =>
    m.id ? [m.id, m.name, m.dose] : [m.name, m.dose]
  );
  return [
    r.id,
    r.date,
    r.time,
    r.measuredAt,
    r.glucoseMgDl,
    meds,
    r.notes,
    r.createdAt,
    r.updatedAt,
    r.deletedAt ?? null,
  ];
}

function encodePreset(p: MedicationPreset): CompactPresetTuple {
  return [
    p.id,
    p.name,
    p.defaultDose,
    p.active ? 1 : 0,
    p.sortOrder,
    p.updatedAt,
    p.deletedAt ?? null,
  ];
}

/**
 * Serializes readings and presets into one (or more, if large) compact minified JSON
 * backup documents suitable for storing safely in Firestore under users/{uid}/backups/.
 */
export function buildCompactBackupDocuments(
  readings: Reading[],
  presets: MedicationPreset[],
  createdAt: number = Date.now(),
  maxChunkBytes: number = DEFAULT_MAX_CHUNK_BYTES
): CompactBackupDocument[] {
  const baseId = formatBackupBaseId(createdAt);
  const encodedReadings = readings.map(encodeReading);
  const encodedPresets = presets.map(encodePreset);

  const singlePayload = JSON.stringify({
    v: BACKUP_FORMAT_VERSION,
    t: createdAt,
    r: encodedReadings,
    p: encodedPresets,
  } satisfies CompactBackupPayload);

  if (utf8ByteLength(singlePayload) <= maxChunkBytes) {
    return [
      {
        id: baseId,
        version: BACKUP_FORMAT_VERSION,
        createdAt,
        readingsCount: readings.length,
        presetsCount: presets.length,
        part: 1,
        totalParts: 1,
        payloadJson: singlePayload,
      },
    ];
  }

  // Split readings across multiple compact documents when exceeding maxChunkBytes
  const chunks: { r: CompactReadingTuple[]; p: CompactPresetTuple[] }[] = [];
  let currentReadings: CompactReadingTuple[] = [];
  let includePresets = true;

  for (const tuple of encodedReadings) {
    const candidatePayload = JSON.stringify({
      v: BACKUP_FORMAT_VERSION,
      t: createdAt,
      r: [...currentReadings, tuple],
      p: includePresets ? encodedPresets : [],
    } satisfies CompactBackupPayload);

    if (currentReadings.length > 0 && utf8ByteLength(candidatePayload) > maxChunkBytes) {
      chunks.push({
        r: currentReadings,
        p: includePresets ? encodedPresets : [],
      });
      includePresets = false;
      currentReadings = [tuple];
    } else {
      currentReadings.push(tuple);
    }
  }

  if (currentReadings.length > 0 || chunks.length === 0) {
    chunks.push({
      r: currentReadings,
      p: includePresets ? encodedPresets : [],
    });
  }

  const totalParts = chunks.length;
  return chunks.map((chunk, idx) => {
    const part = idx + 1;
    const payloadJson = JSON.stringify({
      v: BACKUP_FORMAT_VERSION,
      t: createdAt,
      r: chunk.r,
      p: chunk.p,
    } satisfies CompactBackupPayload);
    return {
      id: totalParts === 1 ? baseId : `${baseId}-p${part}`,
      version: BACKUP_FORMAT_VERSION,
      createdAt,
      readingsCount: chunk.r.length,
      presetsCount: chunk.p.length,
      part,
      totalParts,
      payloadJson,
    };
  });
}

/**
 * Decodes a compact JSON backup payload back into structured Readings and Presets.
 */
export function parseCompactBackupPayload(payloadJson: string): {
  readings: Reading[];
  presets: MedicationPreset[];
} {
  const parsed = JSON.parse(payloadJson) as Partial<CompactBackupPayload>;

  const readings: Reading[] = Array.isArray(parsed.r)
    ? parsed.r.map((tuple) => {
        const [
          id,
          date,
          time,
          measuredAt,
          glucoseMgDl,
          rawMeds,
          notes,
          createdAt,
          updatedAt,
          deletedAt,
        ] = tuple;

        const medications: MedicationEntry[] = Array.isArray(rawMeds)
          ? rawMeds.map((m, idx) =>
              m.length === 3
                ? { id: m[0], name: m[1], dose: m[2] }
                : { id: `${id}-m${idx}`, name: m[0], dose: m[1] }
            )
          : [];

        return {
          id,
          date,
          time,
          measuredAt,
          glucoseMgDl,
          medications,
          notes: notes ?? '',
          syncStatus: 'synced',
          createdAt,
          updatedAt,
          deletedAt: deletedAt ?? null,
        };
      })
    : [];

  const presets: MedicationPreset[] = Array.isArray(parsed.p)
    ? parsed.p.map(([id, name, defaultDose, active, sortOrder, updatedAt, deletedAt]) => ({
        id,
        name,
        defaultDose: defaultDose ?? '',
        active: active === 1,
        sortOrder,
        updatedAt,
        deletedAt: deletedAt ?? null,
      }))
    : [];

  return { readings, presets };
}
