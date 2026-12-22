import { describe, expect, test } from '@jest/globals';

import { MedicationPreset, Reading } from '@/types/models';
import {
  buildCompactBackupDocuments,
  parseCompactBackupPayload,
} from '@/utils/backupSerializer';

const SAMPLE_READINGS: Reading[] = [
  {
    id: 'r1',
    date: '2026-12-18',
    time: '19:00',
    measuredAt: 1797631200000,
    glucoseMgDl: 158,
    medications: [
      { id: 'm1', name: 'Insulina', dose: '1.0 UI' },
      { id: 'm2', name: 'Dapa', dose: '2,5mg' },
      { id: 'm3', name: 'Antifúngico', dose: '' },
    ],
    notes: 'trocado tiras medicação',
    syncStatus: 'synced',
    createdAt: 1797631200000,
    updatedAt: 1797631200000,
    deletedAt: null,
  },
  {
    id: 'r2',
    date: '2026-12-20',
    time: '20:00',
    measuredAt: 1797807600000,
    glucoseMgDl: 199,
    medications: [{ id: 'm4', name: 'Insulina', dose: '1.0 UI' }],
    notes: '0.7 corpos cetônicos',
    syncStatus: 'synced',
    createdAt: 1797807600000,
    updatedAt: 1797807600000,
    deletedAt: 1797808000000,
  },
];

const SAMPLE_PRESETS: MedicationPreset[] = [
  {
    id: 'preset-insulina',
    name: 'Insulina',
    defaultDose: '1.0 UI',
    active: true,
    sortOrder: 0,
    updatedAt: 1797631200000,
    deletedAt: null,
  },
  {
    id: 'preset-dapa',
    name: 'Dapa',
    defaultDose: '2,5mg',
    active: false,
    sortOrder: 1,
    updatedAt: 1797631200000,
    deletedAt: null,
  },
];

describe('backupSerializer', () => {
  test('round-trips readings and presets losslessly in a compact JSON document', () => {
    const docs = buildCompactBackupDocuments(
      SAMPLE_READINGS,
      SAMPLE_PRESETS,
      new Date(2026, 11, 21, 22, 25, 0).getTime()
    );

    expect(docs).toHaveLength(1);
    expect(docs[0].id).toBe('backup-2026-12-21_22-25-00');
    expect(docs[0].readingsCount).toBe(2);
    expect(docs[0].presetsCount).toBe(2);
    expect(docs[0].part).toBe(1);
    expect(docs[0].totalParts).toBe(1);

    // Must be smaller than standard verbose JSON
    const verboseSize = JSON.stringify({ readings: SAMPLE_READINGS, presets: SAMPLE_PRESETS }).length;
    expect(docs[0].payloadJson.length).toBeLessThan(verboseSize);

    const decoded = parseCompactBackupPayload(docs[0].payloadJson);
    expect(decoded.readings).toEqual(SAMPLE_READINGS);
    expect(decoded.presets).toEqual(SAMPLE_PRESETS);
  });

  test('splits large histories into multiple compact parts safely under maxChunkBytes', () => {
    const manyReadings: Reading[] = Array.from({ length: 40 }, (_, i) => ({
      ...SAMPLE_READINGS[0],
      id: `reading-${i}`,
      glucoseMgDl: 150 + i,
      notes: `Observação longa de teste número ${i} para validar a divisão automática em partes.`,
    }));

    const docs = buildCompactBackupDocuments(manyReadings, SAMPLE_PRESETS, 1797900000000, 1200);
    expect(docs.length).toBeGreaterThan(1);
    expect(docs[0].id).toMatch(/-p1$/);
    expect(docs[docs.length - 1].part).toBe(docs.length);

    const combinedReadings = docs.flatMap((d) => parseCompactBackupPayload(d.payloadJson).readings);
    const combinedPresets = docs.flatMap((d) => parseCompactBackupPayload(d.payloadJson).presets);

    expect(combinedReadings).toHaveLength(40);
    expect(combinedPresets).toEqual(SAMPLE_PRESETS);
  });
});
