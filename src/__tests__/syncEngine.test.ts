import { describe, expect, test } from '@jest/globals';

import { ClearCloudSummary, CloudSyncStore, LocalSyncStore, SyncEngine } from '@/services/syncEngine';
import { MedicationPreset, Reading } from '@/types/models';

class MemoryLocalStore implements LocalSyncStore {
  readings = new Map<string, Reading>();
  presets = new Map<string, MedicationPreset>();
  lastSyncAt: number | null = null;

  async getPendingReadings(): Promise<Reading[]> {
    return Array.from(this.readings.values()).filter(
      (r) => r.syncStatus === 'pending' || r.syncStatus === 'error'
    );
  }

  async markReadingsSynced(ids: string[]): Promise<void> {
    for (const id of ids) {
      const existing = this.readings.get(id);
      if (existing) this.readings.set(id, { ...existing, syncStatus: 'synced' });
    }
  }

  async markReadingsSyncError(ids: string[]): Promise<void> {
    for (const id of ids) {
      const existing = this.readings.get(id);
      if (existing) this.readings.set(id, { ...existing, syncStatus: 'error' });
    }
  }

  async upsertReadingsFromCloud(remoteReadings: Reading[]): Promise<void> {
    for (const remote of remoteReadings) {
      const local = this.readings.get(remote.id);
      if (local && local.updatedAt >= remote.updatedAt) continue;
      this.readings.set(remote.id, { ...remote, syncStatus: 'synced' });
    }
  }

  async getAllPresetsForSync(): Promise<MedicationPreset[]> {
    return Array.from(this.presets.values());
  }

  async upsertPresetsFromCloud(remotePresets: MedicationPreset[]): Promise<void> {
    for (const remote of remotePresets) {
      const local = this.presets.get(remote.id);
      if (local && local.updatedAt >= remote.updatedAt) continue;
      this.presets.set(remote.id, { ...remote });
    }
  }

  async getLastSyncAt(): Promise<number | null> {
    return this.lastSyncAt;
  }

  async setLastSyncAt(timestampMs: number): Promise<void> {
    this.lastSyncAt = timestampMs;
  }

  async resetSyncState(): Promise<void> {
    for (const [id, r] of this.readings.entries()) {
      this.readings.set(id, { ...r, syncStatus: 'pending' });
    }
    this.lastSyncAt = 0;
  }
}

class MemoryCloudStore implements CloudSyncStore {
  readings = new Map<string, Reading>();
  presets = new Map<string, MedicationPreset>();
  backups = new Map<string, { readings: Reading[]; presets: MedicationPreset[] }>();
  shouldFail = false;
  shouldFailBackup = false;

  async pushReadings(_userId: string, items: Reading[]): Promise<void> {
    if (this.shouldFail) throw new Error('Sem conexão com a internet');
    for (const r of items) this.readings.set(r.id, { ...r });
  }

  async pullReadingsSince(_userId: string, sinceMs: number): Promise<Reading[]> {
    if (this.shouldFail) throw new Error('Sem conexão com a internet');
    return Array.from(this.readings.values()).filter((r) => r.updatedAt > sinceMs);
  }

  async pushPresets(_userId: string, items: MedicationPreset[]): Promise<void> {
    if (this.shouldFail) throw new Error('Sem conexão com a internet');
    for (const p of items) this.presets.set(p.id, { ...p });
  }

  async pullPresetsSince(_userId: string, sinceMs: number): Promise<MedicationPreset[]> {
    if (this.shouldFail) throw new Error('Sem conexão com a internet');
    return Array.from(this.presets.values()).filter((p) => p.updatedAt > sinceMs);
  }

  async clearCloudData(_userId: string): Promise<ClearCloudSummary> {
    if (this.shouldFail || this.shouldFailBackup) {
      throw new Error('Falha ao salvar backup na nuvem');
    }
    const readingsList = Array.from(this.readings.values());
    const presetsList = Array.from(this.presets.values());
    let backupId: string | null = null;
    if (readingsList.length > 0 || presetsList.length > 0) {
      backupId = 'backup-test-1';
      this.backups.set(backupId, { readings: readingsList, presets: presetsList });
    }
    const deletedCount = readingsList.length + presetsList.length;
    this.readings.clear();
    this.presets.clear();
    return {
      deletedCount,
      backupId,
      backedUpReadings: readingsList.length,
      backedUpPresets: presetsList.length,
    };
  }
}

function makeReading(overrides: Partial<Reading> & { id: string }): Reading {
  return {
    date: '2026-12-21',
    time: '19:20',
    measuredAt: 1000,
    glucoseMgDl: 185,
    medications: [{ id: 'm1', name: 'Insulina', dose: '1.0 UI' }],
    notes: '',
    syncStatus: 'pending',
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    ...overrides,
  };
}

describe('SyncEngine', () => {
  test('pushes offline pending readings to cloud and marks them synced', async () => {
    const local = new MemoryLocalStore();
    const cloud = new MemoryCloudStore();
    const engine = new SyncEngine(local, cloud, () => 5000);

    local.readings.set('r1', makeReading({ id: 'r1', updatedAt: 1500 }));
    local.readings.set('r2', makeReading({ id: 'r2', glucoseMgDl: 199, updatedAt: 1600 }));

    const result = await engine.sync('user-1');

    expect(result.success).toBe(true);
    expect(result.pushedReadings).toBe(2);
    expect(cloud.readings.size).toBe(2);
    expect(local.readings.get('r1')?.syncStatus).toBe('synced');
    expect(local.readings.get('r2')?.syncStatus).toBe('synced');
    expect(local.lastSyncAt).toBe(5000);
  });

  test('keeps local data intact on network failure and succeeds on retry', async () => {
    const local = new MemoryLocalStore();
    const cloud = new MemoryCloudStore();
    cloud.shouldFail = true;
    const engine = new SyncEngine(local, cloud, () => 6000);

    local.readings.set('r1', makeReading({ id: 'r1', updatedAt: 2000 }));

    const failResult = await engine.sync('user-1');
    expect(failResult.success).toBe(false);
    expect(local.readings.get('r1')?.syncStatus).toBe('error');
    expect(local.readings.get('r1')?.glucoseMgDl).toBe(185);
    expect(cloud.readings.size).toBe(0);

    cloud.shouldFail = false;
    const retryResult = await engine.sync('user-1');
    expect(retryResult.success).toBe(true);
    expect(retryResult.pushedReadings).toBe(1);
    expect(local.readings.get('r1')?.syncStatus).toBe('synced');
    expect(cloud.readings.has('r1')).toBe(true);
  });

  test('pulls remote updates using Last-Write-Wins and respects soft delete', async () => {
    const local = new MemoryLocalStore();
    const cloud = new MemoryCloudStore();
    const engine = new SyncEngine(local, cloud, () => 9000);

    // Local has older synced version of r1, newer pending version of r2
    local.readings.set('r1', makeReading({ id: 'r1', glucoseMgDl: 180, updatedAt: 1000, syncStatus: 'synced' }));
    local.readings.set('r2', makeReading({ id: 'r2', glucoseMgDl: 170, updatedAt: 4000, syncStatus: 'pending' }));

    // Cloud has newer soft-deleted r1, older r2, and brand-new r3
    cloud.readings.set('r1', makeReading({ id: 'r1', glucoseMgDl: 180, updatedAt: 3000, deletedAt: 3000 }));
    cloud.readings.set('r2', makeReading({ id: 'r2', glucoseMgDl: 250, updatedAt: 2000 }));
    cloud.readings.set('r3', makeReading({ id: 'r3', glucoseMgDl: 165, updatedAt: 3500 }));

    const result = await engine.sync('user-1');

    expect(result.success).toBe(true);
    expect(local.readings.get('r1')?.deletedAt).toBe(3000);
    // r2 local newer edit won and pushed to cloud
    expect(local.readings.get('r2')?.glucoseMgDl).toBe(170);
    expect(cloud.readings.get('r2')?.glucoseMgDl).toBe(170);
    // r3 pulled from cloud
    expect(local.readings.get('r3')?.glucoseMgDl).toBe(165);
    expect(local.readings.get('r3')?.syncStatus).toBe('synced');
  });

  test('reports incremental progress across 25-item batches', async () => {
    const local = new MemoryLocalStore();
    const cloud = new MemoryCloudStore();
    const engine = new SyncEngine(local, cloud, () => 10000);

    for (let i = 1; i <= 60; i++) {
      local.readings.set(`r${i}`, makeReading({ id: `r${i}`, updatedAt: i }));
    }

    const snapshots: { sent: number; remaining: number }[] = [];
    const result = await engine.sync('user-1', (progress) => {
      if (progress.phase === 'pushing_readings' && progress.sentCount > 0) {
        snapshots.push({ sent: progress.sentCount, remaining: progress.remainingCount });
      }
    });

    expect(result.success).toBe(true);
    expect(result.pushedReadings).toBe(60);
    expect(cloud.readings.size).toBe(60);
    expect(snapshots).toContainEqual({ sent: 25, remaining: 35 });
    expect(snapshots).toContainEqual({ sent: 50, remaining: 10 });
    expect(snapshots).toContainEqual({ sent: 60, remaining: 0 });
  });

  test('saves compact backup BEFORE clearing cloud data and resets local state', async () => {
    const local = new MemoryLocalStore();
    const cloud = new MemoryCloudStore();
    const engine = new SyncEngine(local, cloud, () => 12000);

    local.readings.set('r1', makeReading({ id: 'r1', syncStatus: 'synced' }));
    cloud.readings.set('r1', makeReading({ id: 'r1', syncStatus: 'synced' }));
    local.lastSyncAt = 5000;

    const clearRes = await engine.clearCloudAndResetLocal('user-1');

    expect(clearRes.success).toBe(true);
    expect(clearRes.backupId).toBe('backup-test-1');
    expect(clearRes.backedUpReadings).toBe(1);
    expect(clearRes.deletedCount).toBe(1);
    expect(cloud.backups.get('backup-test-1')?.readings).toHaveLength(1);
    expect(cloud.readings.size).toBe(0);
    expect(local.readings.get('r1')?.syncStatus).toBe('pending');
    expect(local.lastSyncAt).toBe(0);
  });

  test('aborts cloud cleanup when backup fails so nothing is deleted', async () => {
    const local = new MemoryLocalStore();
    const cloud = new MemoryCloudStore();
    cloud.shouldFailBackup = true;
    const engine = new SyncEngine(local, cloud, () => 12000);

    local.readings.set('r1', makeReading({ id: 'r1', syncStatus: 'synced' }));
    cloud.readings.set('r1', makeReading({ id: 'r1', syncStatus: 'synced' }));
    local.lastSyncAt = 5000;

    const clearRes = await engine.clearCloudAndResetLocal('user-1');

    expect(clearRes.success).toBe(false);
    expect(cloud.readings.size).toBe(1);
    expect(local.readings.get('r1')?.syncStatus).toBe('synced');
    expect(local.lastSyncAt).toBe(5000);
  });
});
