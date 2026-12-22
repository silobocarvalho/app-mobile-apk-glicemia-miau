import { getDatabase } from '@/db/database';
import {
  buildDedupeKey,
  MedicationEntry,
  Reading,
  ReadingInput,
  SyncStatus,
} from '@/types/models';
import { combineDateTimeMs } from '@/utils/dateTime';
import { sanitizeMedications } from '@/utils/medicationUtils';
import { generateId } from '@/utils/uuid';

interface ReadingRow {
  id: string;
  date: string;
  time: string;
  measured_at: number;
  glucose_mg_dl: number;
  medications_json: string;
  notes: string;
  sync_status: SyncStatus;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

function parseMedicationsJson(json: string): MedicationEntry[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        id: typeof item.id === 'string' && item.id ? item.id : generateId(),
        name: typeof item.name === 'string' ? item.name : '',
        dose: typeof item.dose === 'string' ? item.dose : '',
      }))
      .filter((item) => item.name.trim().length > 0);
  } catch {
    return [];
  }
}

function mapRowToReading(row: ReadingRow): Reading {
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    measuredAt: row.measured_at,
    glucoseMgDl: row.glucose_mg_dl,
    medications: parseMedicationsJson(row.medications_json),
    notes: row.notes ?? '',
    syncStatus: row.sync_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

export async function listReadings(options?: {
  fromDate?: string;
  toDate?: string;
}): Promise<Reading[]> {
  const db = await getDatabase();
  const clauses = ['deleted_at IS NULL'];
  const params: (string | number)[] = [];

  if (options?.fromDate) {
    clauses.push('date >= ?');
    params.push(options.fromDate);
  }
  if (options?.toDate) {
    clauses.push('date <= ?');
    params.push(options.toDate);
  }

  const sql = `SELECT * FROM readings WHERE ${clauses.join(
    ' AND '
  )} ORDER BY measured_at DESC, created_at DESC`;
  const rows = await db.getAllAsync<ReadingRow>(sql, ...params);
  return rows.map(mapRowToReading);
}

export async function getReadingById(id: string): Promise<Reading | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<ReadingRow>(
    'SELECT * FROM readings WHERE id = ? AND deleted_at IS NULL',
    id
  );
  return row ? mapRowToReading(row) : null;
}

export async function getLatestReading(): Promise<Reading | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<ReadingRow>(
    'SELECT * FROM readings WHERE deleted_at IS NULL ORDER BY measured_at DESC, created_at DESC LIMIT 1'
  );
  return row ? mapRowToReading(row) : null;
}

export async function createReading(input: ReadingInput): Promise<Reading> {
  const db = await getDatabase();
  const now = Date.now();
  const medications = sanitizeMedications(input.medications);
  const measuredAt = combineDateTimeMs(input.date, input.time);
  const reading: Reading = {
    id: generateId(),
    date: input.date,
    time: input.time,
    measuredAt,
    glucoseMgDl: Math.round(input.glucoseMgDl),
    medications,
    notes: input.notes.trim(),
    syncStatus: 'pending',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  await db.runAsync(
    `INSERT INTO readings
     (id, date, time, measured_at, glucose_mg_dl, medications_json, notes, sync_status, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    reading.id,
    reading.date,
    reading.time,
    reading.measuredAt,
    reading.glucoseMgDl,
    JSON.stringify(reading.medications),
    reading.notes,
    reading.syncStatus,
    reading.createdAt,
    reading.updatedAt
  );

  return reading;
}

export async function updateReading(id: string, input: ReadingInput): Promise<Reading> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<ReadingRow>('SELECT * FROM readings WHERE id = ?', id);
  if (!existing) {
    throw new Error('Medição não encontrada.');
  }

  const now = Date.now();
  const medications = sanitizeMedications(input.medications);
  const measuredAt = combineDateTimeMs(input.date, input.time);
  const updated: Reading = {
    id,
    date: input.date,
    time: input.time,
    measuredAt,
    glucoseMgDl: Math.round(input.glucoseMgDl),
    medications,
    notes: input.notes.trim(),
    syncStatus: 'pending',
    createdAt: existing.created_at,
    updatedAt: now,
    deletedAt: null,
  };

  await db.runAsync(
    `UPDATE readings
     SET date = ?, time = ?, measured_at = ?, glucose_mg_dl = ?, medications_json = ?,
         notes = ?, sync_status = 'pending', updated_at = ?, deleted_at = NULL
     WHERE id = ?`,
    updated.date,
    updated.time,
    updated.measuredAt,
    updated.glucoseMgDl,
    JSON.stringify(updated.medications),
    updated.notes,
    updated.updatedAt,
    id
  );

  return updated;
}

export async function softDeleteReading(id: string): Promise<void> {
  const db = await getDatabase();
  const now = Date.now();
  await db.runAsync(
    `UPDATE readings
     SET deleted_at = ?, updated_at = ?, sync_status = 'pending'
     WHERE id = ?`,
    now,
    now,
    id
  );
}

export async function getExistingDedupeKeys(): Promise<Set<string>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ date: string; time: string; glucose_mg_dl: number }>(
    'SELECT date, time, glucose_mg_dl FROM readings WHERE deleted_at IS NULL'
  );
  const keys = new Set<string>();
  for (const row of rows) {
    keys.add(buildDedupeKey(row.date, row.time, row.glucose_mg_dl));
  }
  return keys;
}

export async function bulkImportReadings(inputs: ReadingInput[]): Promise<number> {
  if (inputs.length === 0) return 0;
  const db = await getDatabase();
  const existingKeys = await getExistingDedupeKeys();
  const now = Date.now();
  let inserted = 0;

  await db.withTransactionAsync(async () => {
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      const glucose = Math.round(input.glucoseMgDl);
      const key = buildDedupeKey(input.date, input.time, glucose);
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      const measuredAt = combineDateTimeMs(input.date, input.time);
      const medications = sanitizeMedications(input.medications);
      const stamp = now + i;

      await db.runAsync(
        `INSERT INTO readings
         (id, date, time, measured_at, glucose_mg_dl, medications_json, notes, sync_status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)`,
        generateId(),
        input.date,
        input.time,
        measuredAt,
        glucose,
        JSON.stringify(medications),
        input.notes.trim(),
        stamp,
        stamp
      );
      inserted++;
    }
  });

  return inserted;
}

export async function getPendingReadings(): Promise<Reading[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<ReadingRow>(
    "SELECT * FROM readings WHERE sync_status IN ('pending', 'error') ORDER BY updated_at ASC"
  );
  return rows.map(mapRowToReading);
}

export async function countPendingReadings(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) as count FROM readings WHERE sync_status IN ('pending', 'error')"
  );
  return row?.count ?? 0;
}

export async function countSyncedReadings(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) as count FROM readings WHERE deleted_at IS NULL AND sync_status = 'synced'"
  );
  return row?.count ?? 0;
}

export async function markAllReadingsPending(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync("UPDATE readings SET sync_status = 'pending'");
}

export async function markReadingsSynced(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(', ');
  await db.runAsync(
    `UPDATE readings SET sync_status = 'synced' WHERE id IN (${placeholders})`,
    ...ids
  );
}

export async function markReadingsSyncError(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(', ');
  await db.runAsync(
    `UPDATE readings SET sync_status = 'error' WHERE id IN (${placeholders})`,
    ...ids
  );
}

/**
 * Applies remote Firestore readings using Last-Write-Wins based on updatedAt.
 * Preserves local pending changes when local.updatedAt >= remote.updatedAt.
 */
export async function upsertReadingsFromCloud(remoteReadings: Reading[]): Promise<void> {
  if (remoteReadings.length === 0) return;
  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    for (const remote of remoteReadings) {
      const local = await db.getFirstAsync<{ updated_at: number; sync_status: SyncStatus }>(
        'SELECT updated_at, sync_status FROM readings WHERE id = ?',
        remote.id
      );

      if (local && local.updated_at >= remote.updatedAt) {
        continue;
      }

      const medications = sanitizeMedications(remote.medications);
      await db.runAsync(
        `INSERT OR REPLACE INTO readings
         (id, date, time, measured_at, glucose_mg_dl, medications_json, notes, sync_status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', ?, ?, ?)`,
        remote.id,
        remote.date,
        remote.time,
        remote.measuredAt,
        Math.round(remote.glucoseMgDl),
        JSON.stringify(medications),
        remote.notes ?? '',
        remote.createdAt,
        remote.updatedAt,
        remote.deletedAt ?? null
      );
    }
  });
}
