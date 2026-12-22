import { MedicationPreset, Reading } from '@/types/models';

export interface LocalSyncStore {
  getPendingReadings(): Promise<Reading[]>;
  markReadingsSynced(ids: string[]): Promise<void>;
  markReadingsSyncError(ids: string[]): Promise<void>;
  upsertReadingsFromCloud(readings: Reading[]): Promise<void>;
  getAllPresetsForSync(): Promise<MedicationPreset[]>;
  upsertPresetsFromCloud(presets: MedicationPreset[]): Promise<void>;
  getLastSyncAt(): Promise<number | null>;
  setLastSyncAt(timestampMs: number): Promise<void>;
}

export interface CloudSyncStore {
  pushReadings(userId: string, readings: Reading[]): Promise<void>;
  pullReadingsSince(userId: string, sinceMs: number): Promise<Reading[]>;
  pushPresets(userId: string, presets: MedicationPreset[]): Promise<void>;
  pullPresetsSince(userId: string, sinceMs: number): Promise<MedicationPreset[]>;
}

export interface SyncResult {
  success: boolean;
  pushedReadings: number;
  pulledReadings: number;
  pushedPresets: number;
  pulledPresets: number;
  lastSyncAt: number | null;
  error: string | null;
}

const MAX_BATCH_SIZE = 400;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Offline-first Push/Pull SyncEngine with decoupled storage adapters.
 * Guarantees local pending readings are never discarded on network errors.
 */
export class SyncEngine {
  private isSyncing = false;

  constructor(
    private readonly local: LocalSyncStore,
    private readonly cloud: CloudSyncStore,
    private readonly now: () => number = () => Date.now()
  ) {}

  get running(): boolean {
    return this.isSyncing;
  }

  async sync(userId: string): Promise<SyncResult> {
    if (this.isSyncing) {
      return {
        success: false,
        pushedReadings: 0,
        pulledReadings: 0,
        pushedPresets: 0,
        pulledPresets: 0,
        lastSyncAt: await this.local.getLastSyncAt(),
        error: 'Sincronização já em andamento.',
      };
    }

    this.isSyncing = true;
    let pushedReadings = 0;
    let pulledReadings = 0;
    let pushedPresets = 0;
    let pulledPresets = 0;

    try {
      const previousSyncAt = (await this.local.getLastSyncAt()) ?? 0;

      // 1. Push pending local readings in safe Firestore batch chunks
      const pending = await this.local.getPendingReadings();
      if (pending.length > 0) {
        const chunks = chunkArray(pending, MAX_BATCH_SIZE);
        for (const chunk of chunks) {
          const ids = chunk.map((r) => r.id);
          try {
            await this.cloud.pushReadings(userId, chunk);
            await this.local.markReadingsSynced(ids);
            pushedReadings += chunk.length;
          } catch (pushError) {
            await this.local.markReadingsSyncError(ids);
            throw pushError;
          }
        }
      }

      // 2. Push local presets that changed since last sync (or all on first sync)
      const allPresets = await this.local.getAllPresetsForSync();
      const presetsToPush =
        previousSyncAt === 0
          ? allPresets
          : allPresets.filter((p) => p.updatedAt > previousSyncAt);

      if (presetsToPush.length > 0) {
        const presetChunks = chunkArray(presetsToPush, MAX_BATCH_SIZE);
        for (const chunk of presetChunks) {
          await this.cloud.pushPresets(userId, chunk);
          pushedPresets += chunk.length;
        }
      }

      // 3. Pull remote readings modified since previous sync
      const remoteReadings = await this.cloud.pullReadingsSince(userId, previousSyncAt);
      if (remoteReadings.length > 0) {
        await this.local.upsertReadingsFromCloud(remoteReadings);
        pulledReadings = remoteReadings.length;
      }

      // 4. Pull remote presets modified since previous sync
      const remotePresets = await this.cloud.pullPresetsSince(userId, previousSyncAt);
      if (remotePresets.length > 0) {
        await this.local.upsertPresetsFromCloud(remotePresets);
        pulledPresets = remotePresets.length;
      }

      const maxRemoteReadingTs = remoteReadings.reduce(
        (max, r) => Math.max(max, r.updatedAt),
        0
      );
      const maxRemotePresetTs = remotePresets.reduce(
        (max, p) => Math.max(max, p.updatedAt),
        0
      );
      const newSyncAt = Math.max(this.now(), maxRemoteReadingTs, maxRemotePresetTs);
      await this.local.setLastSyncAt(newSyncAt);

      return {
        success: true,
        pushedReadings,
        pulledReadings,
        pushedPresets,
        pulledPresets,
        lastSyncAt: newSyncAt,
        error: null,
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com a nuvem.';
      return {
        success: false,
        pushedReadings,
        pulledReadings,
        pushedPresets,
        pulledPresets,
        lastSyncAt: await this.local.getLastSyncAt(),
        error: message,
      };
    } finally {
      this.isSyncing = false;
    }
  }
}
