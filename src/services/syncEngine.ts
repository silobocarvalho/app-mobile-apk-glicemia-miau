import { MedicationPreset, Reading, SyncProgress } from '@/types/models';

export interface LocalSyncStore {
  getPendingReadings(): Promise<Reading[]>;
  markReadingsSynced(ids: string[]): Promise<void>;
  markReadingsSyncError(ids: string[]): Promise<void>;
  upsertReadingsFromCloud(readings: Reading[]): Promise<void>;
  getAllPresetsForSync(): Promise<MedicationPreset[]>;
  upsertPresetsFromCloud(presets: MedicationPreset[]): Promise<void>;
  getLastSyncAt(): Promise<number | null>;
  setLastSyncAt(timestampMs: number): Promise<void>;
  resetSyncState?(): Promise<void>;
}

export interface ClearCloudSummary {
  deletedCount: number;
  backupId: string | null;
  backedUpReadings: number;
  backedUpPresets: number;
}

export interface CloudSyncStore {
  pushReadings(userId: string, readings: Reading[]): Promise<void>;
  pullReadingsSince(userId: string, sinceMs: number): Promise<Reading[]>;
  pushPresets(userId: string, presets: MedicationPreset[]): Promise<void>;
  pullPresetsSince(userId: string, sinceMs: number): Promise<MedicationPreset[]>;
  clearCloudData?(userId: string): Promise<ClearCloudSummary>;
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

export interface ClearCloudResult {
  success: boolean;
  deletedCount: number;
  backupId: string | null;
  backedUpReadings: number;
  backedUpPresets: number;
  error: string | null;
}

const READING_BATCH_SIZE = 25;
const PRESET_BATCH_SIZE = 100;
const DEFAULT_CLOUD_TIMEOUT_MS = 25000;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Offline-first Push/Pull SyncEngine with decoupled storage adapters,
 * live progress reporting, small fast batches, and per-request timeouts.
 * Guarantees local pending readings are never discarded on network errors.
 */
export class SyncEngine {
  private isSyncing = false;

  constructor(
    private readonly local: LocalSyncStore,
    private readonly cloud: CloudSyncStore,
    private readonly now: () => number = () => Date.now(),
    private readonly requestTimeoutMs: number = DEFAULT_CLOUD_TIMEOUT_MS
  ) {}

  get running(): boolean {
    return this.isSyncing;
  }

  async sync(
    userId: string,
    onProgress?: (progress: SyncProgress) => void
  ): Promise<SyncResult> {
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

      onProgress?.({
        phase: 'preparing',
        totalToSend: 0,
        sentCount: 0,
        remainingCount: 0,
        message: 'Preparando sincronização...',
      });

      // 1. Push pending local readings in small fast batches for live UI progress
      const pending = await this.local.getPendingReadings();
      const totalToSend = pending.length;

      if (totalToSend > 0) {
        const chunks = chunkArray(pending, READING_BATCH_SIZE);
        for (const chunk of chunks) {
          onProgress?.({
            phase: 'pushing_readings',
            totalToSend,
            sentCount: pushedReadings,
            remainingCount: totalToSend - pushedReadings,
            message: `Enviando medições (${pushedReadings} de ${totalToSend})...`,
          });

          const ids = chunk.map((r) => r.id);
          try {
            await withTimeout(
              this.cloud.pushReadings(userId, chunk),
              this.requestTimeoutMs,
              'Tempo limite ao enviar medições. Verifique sua conexão e tente novamente.'
            );
            await this.local.markReadingsSynced(ids);
            pushedReadings += chunk.length;

            onProgress?.({
              phase: 'pushing_readings',
              totalToSend,
              sentCount: pushedReadings,
              remainingCount: totalToSend - pushedReadings,
              message: `Enviando medições (${pushedReadings} de ${totalToSend})...`,
            });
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
        onProgress?.({
          phase: 'pushing_presets',
          totalToSend,
          sentCount: pushedReadings,
          remainingCount: 0,
          message: 'Sincronizando medicações rápidas...',
        });

        const presetChunks = chunkArray(presetsToPush, PRESET_BATCH_SIZE);
        for (const chunk of presetChunks) {
          await withTimeout(
            this.cloud.pushPresets(userId, chunk),
            this.requestTimeoutMs,
            'Tempo limite ao enviar medicações rápidas.'
          );
          pushedPresets += chunk.length;
        }
      }

      // 3. Pull remote readings modified since previous sync
      onProgress?.({
        phase: 'pulling',
        totalToSend,
        sentCount: pushedReadings,
        remainingCount: 0,
        message: 'Verificando atualizações na nuvem...',
      });

      const remoteReadings = await withTimeout(
        this.cloud.pullReadingsSince(userId, previousSyncAt),
        this.requestTimeoutMs,
        'Tempo limite ao buscar medições na nuvem.'
      );
      if (remoteReadings.length > 0) {
        await this.local.upsertReadingsFromCloud(remoteReadings);
        pulledReadings = remoteReadings.length;
      }

      // 4. Pull remote presets modified since previous sync
      const remotePresets = await withTimeout(
        this.cloud.pullPresetsSince(userId, previousSyncAt),
        this.requestTimeoutMs,
        'Tempo limite ao buscar medicações na nuvem.'
      );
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

  /**
   * Deletes all remote Firestore documents for this user and resets local records
   * back to 'pending' so a clean full re-upload can be performed.
   */
  async clearCloudAndResetLocal(
    userId: string,
    onProgress?: (progress: SyncProgress) => void
  ): Promise<ClearCloudResult> {
    if (this.isSyncing) {
      return {
        success: false,
        deletedCount: 0,
        backupId: null,
        backedUpReadings: 0,
        backedUpPresets: 0,
        error: 'Aguarde a sincronização atual terminar.',
      };
    }
    if (!this.cloud.clearCloudData || !this.local.resetSyncState) {
      return {
        success: false,
        deletedCount: 0,
        backupId: null,
        backedUpReadings: 0,
        backedUpPresets: 0,
        error: 'Limpeza da nuvem não suportada neste adaptador.',
      };
    }

    this.isSyncing = true;
    try {
      onProgress?.({
        phase: 'backing_up',
        totalToSend: 0,
        sentCount: 0,
        remainingCount: 0,
        message: 'Criando backup compactado na nuvem antes de limpar...',
      });

      const summary = await withTimeout(
        this.cloud.clearCloudData(userId),
        this.requestTimeoutMs * 3,
        'Tempo limite ao criar backup e limpar registros da nuvem.'
      );

      await this.local.resetSyncState();
      return {
        success: true,
        deletedCount: summary.deletedCount,
        backupId: summary.backupId,
        backedUpReadings: summary.backedUpReadings,
        backedUpPresets: summary.backedUpPresets,
        error: null,
      };
    } catch (err) {
      return {
        success: false,
        deletedCount: 0,
        backupId: null,
        backedUpReadings: 0,
        backedUpPresets: 0,
        error: err instanceof Error ? err.message : 'Erro ao limpar registros da nuvem.',
      };
    } finally {
      this.isSyncing = false;
    }
  }
}
