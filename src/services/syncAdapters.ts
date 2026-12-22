import {
  collection,
  doc,
  Firestore,
  getDocs,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';

import {
  getMeta,
  listAllPresetsForSync,
  setMeta,
  upsertPresetsFromCloud,
} from '@/db/presetsRepository';
import {
  getPendingReadings,
  markAllReadingsPending,
  markReadingsSynced,
  markReadingsSyncError,
  upsertReadingsFromCloud,
} from '@/db/readingsRepository';
import { CloudSyncStore, LocalSyncStore } from '@/services/syncEngine';
import { MedicationEntry, MedicationPreset, Reading } from '@/types/models';

const LAST_SYNC_META_KEY = 'last_sync_at';

export class SqliteLocalStore implements LocalSyncStore {
  getPendingReadings(): Promise<Reading[]> {
    return getPendingReadings();
  }

  markReadingsSynced(ids: string[]): Promise<void> {
    return markReadingsSynced(ids);
  }

  markReadingsSyncError(ids: string[]): Promise<void> {
    return markReadingsSyncError(ids);
  }

  upsertReadingsFromCloud(readings: Reading[]): Promise<void> {
    return upsertReadingsFromCloud(readings);
  }

  getAllPresetsForSync(): Promise<MedicationPreset[]> {
    return listAllPresetsForSync();
  }

  upsertPresetsFromCloud(presets: MedicationPreset[]): Promise<void> {
    return upsertPresetsFromCloud(presets);
  }

  async getLastSyncAt(): Promise<number | null> {
    const raw = await getMeta(LAST_SYNC_META_KEY);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }

  async setLastSyncAt(timestampMs: number): Promise<void> {
    await setMeta(LAST_SYNC_META_KEY, String(Math.round(timestampMs)));
  }

  async resetSyncState(): Promise<void> {
    await markAllReadingsPending();
    await setMeta(LAST_SYNC_META_KEY, '0');
  }
}

export class FirestoreCloudStore implements CloudSyncStore {
  constructor(private readonly db: Firestore) {}

  async pushReadings(userId: string, readings: Reading[]): Promise<void> {
    const batch = writeBatch(this.db);
    for (const r of readings) {
      const ref = doc(this.db, 'users', userId, 'readings', r.id);
      batch.set(ref, {
        id: r.id,
        date: r.date,
        time: r.time,
        measuredAt: r.measuredAt,
        glucoseMgDl: r.glucoseMgDl,
        medications: r.medications,
        notes: r.notes,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        deletedAt: r.deletedAt,
      });
    }
    await batch.commit();
  }

  async pullReadingsSince(userId: string, sinceMs: number): Promise<Reading[]> {
    const colRef = collection(this.db, 'users', userId, 'readings');
    const q = sinceMs > 0 ? query(colRef, where('updatedAt', '>', sinceMs)) : colRef;
    const snapshot = await getDocs(q);

    const results: Reading[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const medications: MedicationEntry[] = Array.isArray(data.medications)
        ? data.medications
            .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
            .map((item) => ({
              id: typeof item.id === 'string' ? item.id : `${docSnap.id}-med`,
              name: typeof item.name === 'string' ? item.name : '',
              dose: typeof item.dose === 'string' ? item.dose : '',
            }))
            .filter((m) => m.name.trim().length > 0)
        : [];

      results.push({
        id: typeof data.id === 'string' ? data.id : docSnap.id,
        date: String(data.date ?? ''),
        time: String(data.time ?? ''),
        measuredAt: Number(data.measuredAt ?? 0),
        glucoseMgDl: Number(data.glucoseMgDl ?? 0),
        medications,
        notes: typeof data.notes === 'string' ? data.notes : '',
        syncStatus: 'synced',
        createdAt: Number(data.createdAt ?? data.updatedAt ?? 0),
        updatedAt: Number(data.updatedAt ?? 0),
        deletedAt: typeof data.deletedAt === 'number' ? data.deletedAt : null,
      });
    });

    return results;
  }

  async pushPresets(userId: string, presets: MedicationPreset[]): Promise<void> {
    const batch = writeBatch(this.db);
    for (const p of presets) {
      const ref = doc(this.db, 'users', userId, 'presets', p.id);
      batch.set(ref, {
        id: p.id,
        name: p.name,
        defaultDose: p.defaultDose,
        active: p.active,
        sortOrder: p.sortOrder,
        updatedAt: p.updatedAt,
        deletedAt: p.deletedAt,
      });
    }
    await batch.commit();
  }

  async pullPresetsSince(userId: string, sinceMs: number): Promise<MedicationPreset[]> {
    const colRef = collection(this.db, 'users', userId, 'presets');
    const q = sinceMs > 0 ? query(colRef, where('updatedAt', '>', sinceMs)) : colRef;
    const snapshot = await getDocs(q);

    const results: MedicationPreset[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      results.push({
        id: typeof data.id === 'string' ? data.id : docSnap.id,
        name: String(data.name ?? ''),
        defaultDose: typeof data.defaultDose === 'string' ? data.defaultDose : '',
        active: data.active !== false,
        sortOrder: Number(data.sortOrder ?? 0),
        updatedAt: Number(data.updatedAt ?? 0),
        deletedAt: typeof data.deletedAt === 'number' ? data.deletedAt : null,
      });
    });

    return results;
  }

  async clearCloudData(userId: string): Promise<number> {
    let deletedCount = 0;
    const collections = ['readings', 'presets'] as const;

    for (const colName of collections) {
      const colRef = collection(this.db, 'users', userId, colName);
      const snapshot = await getDocs(colRef);
      const docs = snapshot.docs;
      const chunkSize = 400;

      for (let i = 0; i < docs.length; i += chunkSize) {
        const batch = writeBatch(this.db);
        const slice = docs.slice(i, i + chunkSize);
        for (const docSnap of slice) {
          batch.delete(docSnap.ref);
        }
        await batch.commit();
        deletedCount += slice.length;
      }
    }

    return deletedCount;
  }
}
