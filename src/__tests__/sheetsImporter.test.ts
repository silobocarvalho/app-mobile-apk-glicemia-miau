import { describe, expect, test } from '@jest/globals';

import { buildDedupeKey } from '@/types/models';
import { parseCsvRows, parseGoogleSheetsCsv } from '@/utils/sheetsImporter';

// Fixture matching the exact rows visible in the user's Google Sheets screenshot
const MIAU_SHEET_CSV = [
  '7 / 12 / 26,20:20,191,"1.5 UI insulina + dapa 2,5mg",',
  '8 / 12 / 26,,,,',
  '8 / 12 / 26,19:50,187,"1.5 UI insulina + dapa 2,5mg",',
  '9 / 12 / 26,,,,',
  '9 / 12 / 26,19:20,185,"1.5 UI insulina + dapa 2,5mg",',
  '10 / 12 / 26,,,,',
  '10 / 12 / 26,19:22,165,"1.5 UI insulina + dapa 2,5mg",',
  '11 / 12 / 26,,,,',
  '11 / 12 / 26,20:00,180,"1.5 UI insulina + dapa 2,5mg",',
  '12 / 12 / 26,,,,',
  '12 / 12 / 26,21:00,169,"1.5 UI insulina + dapa 2,5mg +\nantifungico",',
  '13 / 12 / 26,,,,',
  '13 / 12 / 26,19:40,211,"1.5 UI insulina + dapa 2,5mg +\nantifungico",',
  '14 / 12 / 26,,,,',
  '14 / 12 / 26,20:00,181,"1.5 UI insulina + dapa 2,5mg +\nantifungico",',
  '15 / 12 / 26,,,,',
  '15 / 12 / 26,19:20,177,"1.5 UI insulina + dapa 2,5mg +\nantifungico",',
  '16 / 12 / 26,,,,',
  '16 / 12 / 26,19:00,177,"1.5 UI insulina + dapa 2,5mg +\nantifungico",',
  '17 / 12 / 26,,,,',
  '17 / 12 / 26,20:10,184,"1.5 UI insulina + dapa 2,5mg +\nantifungico",',
  '18 / 12 / 26,,,,',
  '18 / 12 / 26,19:00,158,"1.0 UI insulina + dapa 2,5mg +\nantifungico",trocado tiras medicação',
  '19 / 12 / 26,,,,',
  '19 / 12 / 26,,,,',
  '20 / 12 / 26,,,,',
  '20 / 12 / 26,20:00,199,"1.0 UI insulina + dapa 2,5mg +\nantifungico",',
  '21 / 12 / 26,,,,',
  '21 / 12 / 26,19:20,185,"1.0 UI insulina + dapa 2,5mg +\nantifungico",',
  '22 / 12 / 26,,,,',
].join('\n');

describe('sheetsImporter', () => {
  test('parses Miau Google Sheets CSV accurately with multiline cells and blank rows', () => {
    const preview = parseGoogleSheetsCsv(MIAU_SHEET_CSV);

    expect(preview.validReadings).toHaveLength(14);
    expect(preview.skippedEmptyRows).toBe(16);
    expect(preview.duplicateRows).toBe(0);
    expect(preview.invalidRows).toHaveLength(0);

    // Check first row (2 meds)
    const first = preview.validReadings[0];
    expect(first.date).toBe('2026-12-07');
    expect(first.time).toBe('20:20');
    expect(first.glucoseMgDl).toBe(191);
    expect(first.medications).toHaveLength(2);
    expect(first.medications[0]).toMatchObject({ name: 'Insulina', dose: '1.5 UI' });
    expect(first.medications[1]).toMatchObject({ name: 'Dapa', dose: '2,5mg' });

    // Check 18/12/26 row (3 meds + note)
    const dec18 = preview.validReadings.find((r) => r.date === '2026-12-18');
    expect(dec18).toBeDefined();
    expect(dec18?.time).toBe('19:00');
    expect(dec18?.glucoseMgDl).toBe(158);
    expect(dec18?.notes).toBe('trocado tiras medicação');
    expect(dec18?.medications).toHaveLength(3);
    expect(dec18?.medications[0]).toMatchObject({ name: 'Insulina', dose: '1.0 UI' });
    expect(dec18?.medications[1]).toMatchObject({ name: 'Dapa', dose: '2,5mg' });
    expect(dec18?.medications[2]).toMatchObject({ name: 'Antifúngico', dose: '' });

    // Discovered presets should include all 3 unique medications
    expect(preview.discoveredPresets.map((p) => p.name)).toEqual([
      'Insulina',
      'Dapa',
      'Antifúngico',
    ]);
  });

  test('deduplicates readings already stored locally on re-import', () => {
    const firstPass = parseGoogleSheetsCsv(MIAU_SHEET_CSV);
    const existingKeys = new Set(
      firstPass.validReadings.map((r) => buildDedupeKey(r.date, r.time, r.glucoseMgDl))
    );

    const secondPass = parseGoogleSheetsCsv(MIAU_SHEET_CSV, existingKeys);
    expect(secondPass.validReadings).toHaveLength(0);
    expect(secondPass.duplicateRows).toBe(14);
  });

  test('supports semicolon-delimited CSV with header row', () => {
    const csv = [
      'Data;Hora;Glicemia;Medicações;Observações',
      '21/12/2026;19:20;185;1.0 UI insulina + dapa 2,5mg;comeu bem',
    ].join('\r\n');

    const rows = parseCsvRows(csv);
    expect(rows).toHaveLength(2);

    const preview = parseGoogleSheetsCsv(csv);
    expect(preview.validReadings).toHaveLength(1);
    expect(preview.validReadings[0].notes).toBe('comeu bem');
    expect(preview.validReadings[0].medications).toHaveLength(2);
  });
});
