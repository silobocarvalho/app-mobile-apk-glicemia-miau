import { describe, expect, test } from '@jest/globals';

import { Reading } from '@/types/models';
import { searchReadings } from '@/utils/readingSearch';

function makeReading(overrides: Partial<Reading> & { id: string }): Reading {
  return {
    date: '2026-12-21',
    time: '19:20',
    measuredAt: 1000,
    glucoseMgDl: 185,
    medications: [],
    notes: '',
    syncStatus: 'synced',
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    ...overrides,
  };
}

const DATASET: Reading[] = [
  makeReading({
    id: 'r1',
    date: '2026-08-04',
    time: '07:40',
    glucoseMgDl: 98,
    notes: '0.7 corpos cetônicos',
  }),
  makeReading({
    id: 'r2',
    date: '2026-08-01',
    time: '18:20',
    glucoseMgDl: 102,
    notes: '0.1 corpos cetônicos',
  }),
  makeReading({
    id: 'r3',
    date: '2026-08-08',
    time: '08:40',
    glucoseMgDl: 186,
    medications: [{ id: 'm1', name: 'Dapa', dose: '' }],
    notes: '0.6 corpos cetônicos',
  }),
  makeReading({
    id: 'r4',
    date: '2026-10-01',
    time: '21:13',
    glucoseMgDl: 59,
    medications: [{ id: 'm2', name: 'Gabapentina', dose: '' }],
    notes: 'com freestyle · metade sache · provavel falha no comedouro',
  }),
  makeReading({
    id: 'r5',
    date: '2026-12-18',
    time: '19:00',
    glucoseMgDl: 158,
    medications: [
      { id: 'm3', name: 'Insulina', dose: '1.0 UI' },
      { id: 'm4', name: 'Dapa', dose: '2,5mg' },
      { id: 'm5', name: 'Antifúngico', dose: '' },
    ],
    notes: 'trocado tiras medicação',
  }),
  makeReading({
    id: 'r6',
    date: '2026-10-14',
    time: '08:00',
    glucoseMgDl: 203,
    medications: [
      { id: 'm6', name: 'Dapa', dose: '2,5mg' },
      { id: 'm7', name: 'Insulina', dose: '1.0 UI' },
      { id: 'm8', name: 'Meloxicam', dose: '0.25mg' },
    ],
    notes: 'corpos cetônicos 0,7 repetido',
  }),
];

describe('readingSearch', () => {
  test('matches "0.7 cetonicos" accurately across dot and comma decimals without matching 0.1 or 0.6', () => {
    const results = searchReadings(DATASET, '0.7 cetonicos');
    expect(results.map((r) => r.id)).toEqual(['r1', 'r6']);
  });

  test('supports comma decimal query "0,7 cetonico" (singular)', () => {
    const results = searchReadings(DATASET, '0,7 cetonico');
    expect(results.map((r) => r.id)).toEqual(['r1', 'r6']);
  });

  test('handles typos and similar words (fuzzy matching)', () => {
    expect(searchReadings(DATASET, 'freestile').map((r) => r.id)).toEqual(['r4']);
    expect(searchReadings(DATASET, 'antifugico').map((r) => r.id)).toEqual(['r5']);
    expect(searchReadings(DATASET, 'meloxican').map((r) => r.id)).toEqual(['r6']);
  });

  test('searches by glucose value', () => {
    expect(searchReadings(DATASET, '59').map((r) => r.id)).toEqual(['r4']);
    expect(searchReadings(DATASET, '158').map((r) => r.id)).toEqual(['r5']);
  });

  test('searches by medication name and decimal dose', () => {
    expect(searchReadings(DATASET, 'dapa 2.5').map((r) => r.id)).toEqual(['r5', 'r6']);
    expect(searchReadings(DATASET, 'meloxicam').map((r) => r.id)).toEqual(['r6']);
  });

  test('searches by date format', () => {
    expect(searchReadings(DATASET, '18/12').map((r) => r.id)).toEqual(['r5']);
    expect(searchReadings(DATASET, '04/08/2026').map((r) => r.id)).toEqual(['r1']);
  });

  test('returns all readings unchanged for empty query', () => {
    expect(searchReadings(DATASET, '   ')).toHaveLength(DATASET.length);
  });
});
