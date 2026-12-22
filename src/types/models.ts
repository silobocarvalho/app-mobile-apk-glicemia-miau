export interface MedicationEntry {
  id: string;
  name: string;
  dose: string;
}

export type SyncStatus = 'pending' | 'synced' | 'error';

export interface Reading {
  id: string;
  date: string; // YYYY-MM-DD (local time)
  time: string; // HH:mm (local time)
  measuredAt: number; // ms epoch
  glucoseMgDl: number;
  medications: MedicationEntry[];
  notes: string;
  syncStatus: SyncStatus;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ReadingInput {
  date: string;
  time: string;
  glucoseMgDl: number;
  medications: MedicationEntry[];
  notes: string;
}

export interface MedicationPreset {
  id: string;
  name: string;
  defaultDose: string;
  active: boolean;
  sortOrder: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface GlucoseThresholds {
  lowMax: number; // < lowMax + 1 => hipoglicemia (default: <= 69, i.e. < 70)
  targetMax: number; // <= targetMax => controlada (default: 70..180)
  elevatedMax: number; // <= elevatedMax => atencao (default: 181..250); > elevatedMax => alta
}

export interface PetProfile {
  name: string;
  thresholds: GlucoseThresholds;
}

export const DEFAULT_THRESHOLDS: GlucoseThresholds = {
  lowMax: 69,
  targetMax: 180,
  elevatedMax: 250,
};

export const DEFAULT_PET_PROFILE: PetProfile = {
  name: 'Miau',
  thresholds: DEFAULT_THRESHOLDS,
};

export type SyncEngineState =
  | 'idle'
  | 'syncing'
  | 'offline'
  | 'unconfigured'
  | 'unauthenticated'
  | 'error';

export interface SyncProgress {
  phase:
    | 'preparing'
    | 'pushing_readings'
    | 'pushing_presets'
    | 'pulling'
    | 'backing_up'
    | 'clearing';
  totalToSend: number;
  sentCount: number;
  remainingCount: number;
  message: string;
}

export interface SyncSummary {
  state: SyncEngineState;
  pendingCount: number;
  syncedCount: number;
  lastSyncAt: number | null;
  lastError: string | null;
  progress: SyncProgress | null;
}

export interface InvalidCsvRow {
  line: number;
  reason: string;
}

export interface DiscoveredPreset {
  name: string;
  defaultDose: string;
}

export interface CsvImportPreview {
  validReadings: ReadingInput[];
  skippedEmptyRows: number;
  duplicateRows: number;
  invalidRows: InvalidCsvRow[];
  discoveredPresets: DiscoveredPreset[];
}

export type GlucoseLevel = 'low' | 'target' | 'elevated' | 'high';

export function classifyGlucose(
  glucoseMgDl: number,
  thresholds: GlucoseThresholds = DEFAULT_THRESHOLDS
): GlucoseLevel {
  if (glucoseMgDl <= thresholds.lowMax) return 'low';
  if (glucoseMgDl <= thresholds.targetMax) return 'target';
  if (glucoseMgDl <= thresholds.elevatedMax) return 'elevated';
  return 'high';
}

export function buildDedupeKey(date: string, time: string, glucoseMgDl: number): string {
  return `${date}|${time}|${glucoseMgDl}`;
}
