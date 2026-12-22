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

  test('parses real 12-column Miau spreadsheet with divergences and routes extra data to notes', () => {
    const fullCsv = [
      ',Manha / Noite?,Horário ,Glicemia medida,Quantidade furos,Fitas medição usadas,Dose insulina (UI),Gotas saíram após administração,Trocado agulha lancetador?,Trocado agulha insulina?,,',
      ',media de 240g por dia,,,,,,,,,,',
      '1 / 2 / 26,Manha,09:00,400,2,2,3,2,Sim,Nao,,',
      '6 / 2 / 26,Noite,-,-,,,,,,,,',
      '10 / 2 / 26,Noite,20:00,336,1,1,3,2,Sim,Sim,"atravessou a pele e como tirei rapidamente, apliquei outra de 2 UI",',
      '10 / 2 / 26,Manha,09:00,-,,,,,,,5 furadas e erro em 3 fitas provavelmente por contaminação com pelo ,',
      '11 / 4 / 26,,,"282,375",,,,,,,,',
      '14 / 6 / 26,Manha,08;10,344,,,3,,,,,',
      '20 / 6 / 26,Manha,07:00,313,,,12:30 247,trocado caixa fita medição .,,,,',
      '28 / 6 / 26,Manha,08:30,369,,,comeu ração escondido ,,,,,',
      '3 / 7 / 26,Noite,19:00,311,,,"3,5",,,,,',
      '13 / 7 / 26,Manha,PULOU,,,,,,,,,',
      '8 / 8 / 26,Noite,08:40,186,,,dapa. 0.6 corpos cetônicos ,,,,,',
      '14 / 9 / 26,Noite,,,,,"dapa 2,5mg + 1 UI insulina ",,,,,',
      '1 / 10 / 26,Noite,21:13,59 com freestyle,,,gabapentina,metade sache,"provavel falha no comedouro, nao soltou comida",,,',
      '14 / 10 / 26,Manha,08:00,203,,,"dapa 2,5mg + 1 UI insulina  + 0.25mg meloxicam",metade sache,,,,',
      '7 / 11 / 26,Noite,,155,,,"gabapentina + 1 UI insulina + dapa 2,5mg",,,,,',
      '18 / 12 / 26,,19:00,158,,,"1.0 UI insulina + dapa 2,5mg + antifungico",trocado tiras medicação ,,,,',
    ].join('\n');

    const preview = parseGoogleSheetsCsv(fullCsv);

    expect(preview.invalidRows).toHaveLength(0);
    // Skipped: media de 240g, 6/2 "-", 10/2 "-", 11/4 "282,375", 13/7 "PULOU", 14/9 empty glucose
    expect(preview.skippedEmptyRows).toBe(6);
    expect(preview.validReadings).toHaveLength(11);

    // 1 / 2 / 26: numeric insulin 3 -> Insulina · 3.0 UI, tracking metrics in notes
    const feb1 = preview.validReadings.find((r) => r.date === '2026-02-01');
    expect(feb1?.glucoseMgDl).toBe(400);
    expect(feb1?.medications).toMatchObject([{ name: 'Insulina', dose: '3.0 UI' }]);
    expect(feb1?.notes).toContain('Furos: 2');
    expect(feb1?.notes).toContain('Fitas: 2');
    expect(feb1?.notes).toContain('Gotas: 2');
    expect(feb1?.notes).toContain('Ag. lancetador: Sim');
    expect(feb1?.notes).toContain('Ag. insulina: Não');

    // 10 / 2 / 26: trailing quoted note preserved
    const feb10 = preview.validReadings.find((r) => r.date === '2026-02-10');
    expect(feb10?.notes).toContain('atravessou a pele e como tirei rapidamente, apliquei outra de 2 UI');

    // 14 / 6 / 26: semicolon typo time "08;10" parsed as "08:10"
    const jun14 = preview.validReadings.find((r) => r.date === '2026-06-14');
    expect(jun14?.time).toBe('08:10');

    // 20 / 6 / 26: "12:30 247" in med col moved to notes
    const jun20 = preview.validReadings.find((r) => r.date === '2026-06-20');
    expect(jun20?.medications).toHaveLength(0);
    expect(jun20?.notes).toContain('12:30 247');
    expect(jun20?.notes).toContain('trocado caixa fita medição');

    // 28 / 6 / 26: "comeu ração escondido" moved to notes
    const jun28 = preview.validReadings.find((r) => r.date === '2026-06-28');
    expect(jun28?.medications).toHaveLength(0);
    expect(jun28?.notes).toContain('comeu ração escondido');

    // 3 / 7 / 26: comma decimal insulin "3,5"
    const jul3 = preview.validReadings.find((r) => r.date === '2026-07-03');
    expect(jul3?.medications).toMatchObject([{ name: 'Insulina', dose: '3.5 UI' }]);

    // 8 / 8 / 26: "dapa. 0.6 corpos cetônicos"
    const aug8 = preview.validReadings.find((r) => r.date === '2026-08-08');
    expect(aug8?.medications).toMatchObject([{ name: 'Dapa', dose: '' }]);
    expect(aug8?.notes).toContain('0.6 corpos cetônicos');

    // 1 / 10 / 26: "59 com freestyle"
    const oct1 = preview.validReadings.find((r) => r.date === '2026-10-01');
    expect(oct1?.glucoseMgDl).toBe(59);
    expect(oct1?.medications).toMatchObject([{ name: 'Gabapentina', dose: '' }]);
    expect(oct1?.notes).toContain('com freestyle');
    expect(oct1?.notes).toContain('metade sache');
    expect(oct1?.notes).toContain('provavel falha no comedouro, nao soltou comida');

    // 14 / 10 / 26: 3 meds including meloxicam
    const oct14 = preview.validReadings.find((r) => r.date === '2026-10-14');
    expect(oct14?.medications).toMatchObject([
      { name: 'Dapa', dose: '2,5mg' },
      { name: 'Insulina', dose: '1.0 UI' },
      { name: 'Meloxicam', dose: '0.25mg' },
    ]);

    // 7 / 11 / 26: missing time + Noite -> default 19:00
    const nov7 = preview.validReadings.find((r) => r.date === '2026-11-07');
    expect(nov7?.time).toBe('19:00');
    expect(nov7?.medications).toHaveLength(3);

    // 18 / 12 / 26: 3 meds + note
    const dec18 = preview.validReadings.find((r) => r.date === '2026-12-18');
    expect(dec18?.medications).toMatchObject([
      { name: 'Insulina', dose: '1.0 UI' },
      { name: 'Dapa', dose: '2,5mg' },
      { name: 'Antifúngico', dose: '' },
    ]);
    expect(dec18?.notes).toContain('trocado tiras medicação');
  });
});
