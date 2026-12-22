import { describe, expect, test } from '@jest/globals';

import {
  formatInsulinDose,
  formatMedicationItem,
  formatMedicationsSummary,
  isInsulinMedication,
  parseInsulinDoseNumber,
  parseMedicationCell,
  parseMedicationString,
} from '@/utils/medicationUtils';

describe('medicationUtils', () => {
  test('parses 3 distinct medications from spreadsheet string including multiline cell', () => {
    const raw = '1.5 UI insulina + dapa 2,5mg +\nantifungico';
    const result = parseMedicationString(raw);

    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ name: 'Insulina', dose: '1.5 UI' });
    expect(result[1]).toMatchObject({ name: 'Dapa', dose: '2,5mg' });
    expect(result[2]).toMatchObject({ name: 'Antifúngico', dose: '' });
  });

  test('parses 2 medications with comma decimal in insulin dose', () => {
    const result = parseMedicationString('1,0 UI insulina + dapa 2,5mg');

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ name: 'Insulina', dose: '1.0 UI' });
    expect(result[1]).toMatchObject({ name: 'Dapa', dose: '2,5mg' });
  });

  test('parses insulin when name comes before dose', () => {
    const result = parseMedicationString('insulina 1.25 UI');

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: 'Insulina', dose: '1.25 UI' });
  });

  test('detects insulin medication case-insensitively and formats quick doses', () => {
    expect(isInsulinMedication('Insulina')).toBe(true);
    expect(isInsulinMedication('insulina glargina')).toBe(true);
    expect(isInsulinMedication('Dapa')).toBe(false);

    expect(parseInsulinDoseNumber('1,5 UI')).toBe(1.5);
    expect(formatInsulinDose(1)).toBe('1.0 UI');
    expect(formatInsulinDose(1.25)).toBe('1.25 UI');
    expect(formatInsulinDose(-0.5)).toBe('0.0 UI');
  });

  test('formats individual medication items and summary', () => {
    const items = [
      { id: '1', name: 'Insulina', dose: '1.0 UI' },
      { id: '2', name: 'Dapa', dose: '2,5mg' },
      { id: '3', name: 'Antifúngico', dose: '' },
    ];

    expect(formatMedicationItem(items[0])).toBe('Insulina · 1.0 UI');
    expect(formatMedicationItem(items[2])).toBe('Antifúngico');
    expect(formatMedicationsSummary(items)).toBe(
      'Insulina (1.0 UI) + Dapa (2,5mg) + Antifúngico'
    );
  });

  test('handles plain numeric insulin, mixed notes, and stray text in medication cell', () => {
    expect(parseMedicationCell('3', { numericMeansInsulin: true })).toMatchObject({
      medications: [{ name: 'Insulina', dose: '3.0 UI' }],
      extraNotes: [],
    });

    expect(parseMedicationCell('3,5', { numericMeansInsulin: true })).toMatchObject({
      medications: [{ name: 'Insulina', dose: '3.5 UI' }],
      extraNotes: [],
    });

    expect(parseMedicationCell('0', { numericMeansInsulin: true })).toEqual({
      medications: [],
      extraNotes: [],
    });

    expect(parseMedicationCell('dapa. 0.6 corpos cetônicos')).toMatchObject({
      medications: [{ name: 'Dapa', dose: '' }],
      extraNotes: ['0.6 corpos cetônicos'],
    });

    expect(parseMedicationCell('comeu ração escondido')).toEqual({
      medications: [],
      extraNotes: ['comeu ração escondido'],
    });

    expect(parseMedicationCell('12:30 247')).toEqual({
      medications: [],
      extraNotes: ['12:30 247'],
    });

    expect(
      parseMedicationCell('dapa 2,5mg + 1UI insulina + 0.25mg meloxicam').medications
    ).toMatchObject([
      { name: 'Dapa', dose: '2,5mg' },
      { name: 'Insulina', dose: '1.0 UI' },
      { name: 'Meloxicam', dose: '0.25mg' },
    ]);
  });
});
