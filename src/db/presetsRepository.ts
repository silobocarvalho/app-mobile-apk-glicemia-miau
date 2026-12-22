import { getDatabase } from '@/db/database';
import {
  DEFAULT_PET_PROFILE,
  DEFAULT_THRESHOLDS,
  MedicationPreset,
  PetProfile,
} from '@/types/models';
import { normalizeMedicationKey } from '@/utils/medicationUtils';
import { generateId } from '@/utils/uuid';

interface PresetRow {
  id: string;
  name: string;
  default_dose: string;
  active: number;
  sort_order: number;
  updated_at: number;
  deleted_at: number | null;
}

function mapRowToPreset(row: PresetRow): MedicationPreset {
  return {
    id: row.id,
    name: row.name,
    defaultDose: row.default_dose ?? '',
    active: row.active === 1,
    sortOrder: row.sort_order ?? 0,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

export async function listMedicationPresets(
  includeInactive = false
): Promise<MedicationPreset[]> {
  const db = await getDatabase();
  const whereClause = includeInactive
    ? 'deleted_at IS NULL'
    : 'deleted_at IS NULL AND active = 1';
  const rows = await db.getAllAsync<PresetRow>(
    `SELECT * FROM medication_presets WHERE ${whereClause} ORDER BY sort_order ASC, name ASC`
  );
  return rows.map(mapRowToPreset);
}

export async function listAllPresetsForSync(): Promise<MedicationPreset[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<PresetRow>(
    'SELECT * FROM medication_presets ORDER BY sort_order ASC'
  );
  return rows.map(mapRowToPreset);
}

export async function upsertMedicationPreset(input: {
  id?: string;
  name: string;
  defaultDose: string;
  active?: boolean;
  sortOrder?: number;
}): Promise<MedicationPreset> {
  const db = await getDatabase();
  const now = Date.now();
  const id = input.id ?? generateId();
  const trimmedName = input.name.trim();
  const trimmedDose = input.defaultDose.trim();

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined) {
    const maxRow = await db.getFirstAsync<{ maxOrder: number | null }>(
      'SELECT MAX(sort_order) as maxOrder FROM medication_presets WHERE deleted_at IS NULL'
    );
    sortOrder = (maxRow?.maxOrder ?? -1) + 1;
  }

  const active = input.active ?? true;

  await db.runAsync(
    `INSERT OR REPLACE INTO medication_presets
     (id, name, default_dose, active, sort_order, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    id,
    trimmedName,
    trimmedDose,
    active ? 1 : 0,
    sortOrder,
    now
  );

  return {
    id,
    name: trimmedName,
    defaultDose: trimmedDose,
    active,
    sortOrder,
    updatedAt: now,
    deletedAt: null,
  };
}

export async function deleteMedicationPreset(id: string): Promise<void> {
  const db = await getDatabase();
  const now = Date.now();
  await db.runAsync(
    'UPDATE medication_presets SET deleted_at = ?, active = 0, updated_at = ? WHERE id = ?',
    now,
    now,
    id
  );
}

export async function ensurePresetsExist(
  items: { name: string; defaultDose: string }[]
): Promise<void> {
  if (items.length === 0) return;
  const db = await getDatabase();
  const existing = await listMedicationPresets(true);
  const existingKeys = new Set(existing.map((p) => normalizeMedicationKey(p.name)));
  let nextOrder = existing.reduce((max, p) => Math.max(max, p.sortOrder), -1) + 1;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    for (const item of items) {
      const key = normalizeMedicationKey(item.name);
      if (!key || existingKeys.has(key)) continue;
      existingKeys.add(key);

      await db.runAsync(
        `INSERT INTO medication_presets
         (id, name, default_dose, active, sort_order, updated_at, deleted_at)
         VALUES (?, ?, ?, 1, ?, ?, NULL)`,
        generateId(),
        item.name.trim(),
        item.defaultDose.trim(),
        nextOrder++,
        now
      );
    }
  });
}

export async function upsertPresetsFromCloud(remotePresets: MedicationPreset[]): Promise<void> {
  if (remotePresets.length === 0) return;
  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    for (const remote of remotePresets) {
      const local = await db.getFirstAsync<{ updated_at: number }>(
        'SELECT updated_at FROM medication_presets WHERE id = ?',
        remote.id
      );
      if (local && local.updated_at >= remote.updatedAt) {
        continue;
      }
      await db.runAsync(
        `INSERT OR REPLACE INTO medication_presets
         (id, name, default_dose, active, sort_order, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        remote.id,
        remote.name,
        remote.defaultDose ?? '',
        remote.active ? 1 : 0,
        remote.sortOrder ?? 0,
        remote.updatedAt,
        remote.deletedAt ?? null
      );
    }
  });
}

export async function getMeta(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?',
    key
  );
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', key, value);
}

const PET_PROFILE_KEY = 'pet_profile';

export async function getPetProfile(): Promise<PetProfile> {
  const raw = await getMeta(PET_PROFILE_KEY);
  if (!raw) return DEFAULT_PET_PROFILE;

  try {
    const parsed = JSON.parse(raw) as Partial<PetProfile>;
    const name =
      typeof parsed.name === 'string' && parsed.name.trim()
        ? parsed.name.trim()
        : DEFAULT_PET_PROFILE.name;
    const t = parsed.thresholds;
    const lowMax =
      t && Number.isFinite(t.lowMax) ? Math.round(t.lowMax) : DEFAULT_THRESHOLDS.lowMax;
    const targetMax =
      t && Number.isFinite(t.targetMax) ? Math.round(t.targetMax) : DEFAULT_THRESHOLDS.targetMax;
    const elevatedMax =
      t && Number.isFinite(t.elevatedMax)
        ? Math.round(t.elevatedMax)
        : DEFAULT_THRESHOLDS.elevatedMax;

    if (lowMax < targetMax && targetMax < elevatedMax) {
      return { name, thresholds: { lowMax, targetMax, elevatedMax } };
    }
    return { name, thresholds: DEFAULT_THRESHOLDS };
  } catch {
    return DEFAULT_PET_PROFILE;
  }
}

export async function savePetProfile(profile: PetProfile): Promise<void> {
  await setMeta(PET_PROFILE_KEY, JSON.stringify(profile));
}
