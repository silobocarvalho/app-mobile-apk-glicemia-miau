import { describe, expect, test } from '@jest/globals';

import { DEFAULT_PET_PROFILE, Reading } from '@/types/models';
import {
  buildCsvContent,
  buildPdfHtml,
  computeGlucoseStats,
} from '@/utils/reportFormatter';

const SAMPLE_READINGS: Reading[] = [
  {
    id: '1',
    date: '2026-12-18',
    time: '19:00',
    measuredAt: 1000,
    glucoseMgDl: 158,
    medications: [
      { id: 'm1', name: 'Insulina', dose: '1.0 UI' },
      { id: 'm2', name: 'Dapa', dose: '2,5mg' },
      { id: 'm3', name: 'Antifúngico', dose: '' },
    ],
    notes: 'trocado tiras, medicação "nova"',
    syncStatus: 'synced',
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
  },
  {
    id: '2',
    date: '2026-12-20',
    time: '20:00',
    measuredAt: 2000,
    glucoseMgDl: 199,
    medications: [{ id: 'm4', name: 'Insulina', dose: '1.0 UI' }],
    notes: '',
    syncStatus: 'pending',
    createdAt: 2000,
    updatedAt: 2000,
    deletedAt: null,
  },
  {
    id: '3',
    date: '2026-12-21',
    time: '19:20',
    measuredAt: 3000,
    glucoseMgDl: 65,
    medications: [],
    notes: 'Baixa antes de comer',
    syncStatus: 'synced',
    createdAt: 3000,
    updatedAt: 3000,
    deletedAt: null,
  },
];

describe('reportFormatter', () => {
  test('computes glucose summary statistics accurately', () => {
    const stats = computeGlucoseStats(SAMPLE_READINGS, DEFAULT_PET_PROFILE.thresholds);

    expect(stats.count).toBe(3);
    expect(stats.average).toBe(141);
    expect(stats.min).toBe(65);
    expect(stats.max).toBe(199);
    expect(stats.lowCount).toBe(1);
    expect(stats.targetCount).toBe(1);
    expect(stats.elevatedCount).toBe(1);
    expect(stats.highCount).toBe(0);
  });

  test('builds UTF-8 BOM CSV escaping commas and quotes properly', () => {
    const csv = buildCsvContent(SAMPLE_READINGS);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Data,Horário,Glicemia (mg/dL),Medicações,Observações');
    expect(csv).toContain('18/12/2026,19:00,158');
    expect(csv).toContain('Insulina (1.0 UI) + Dapa (2,5mg) + Antifúngico');
    expect(csv).toContain('"trocado tiras, medicação ""nova"""');
  });

  test('builds clean veterinary PDF HTML with individual medication pills', () => {
    const html = buildPdfHtml(SAMPLE_READINGS, DEFAULT_PET_PROFILE, 'Últimos 7 dias', 1700000000000);

    expect(html).toContain('Relatório de Glicemia — Miau');
    expect(html).toContain('Últimos 7 dias');
    expect(html).toContain('Insulina · 1.0 UI');
    expect(html).toContain('Dapa · 2,5mg');
    expect(html).toContain('Antifúngico');
    expect(html).toContain('trocado tiras, medicação &quot;nova&quot;');
  });
});
