import {
  classifyGlucose,
  DEFAULT_PET_PROFILE,
  GlucoseLevel,
  GlucoseThresholds,
  PetProfile,
  Reading,
} from '@/types/models';
import { formatDateShortPtBr, formatDateTimePtBr } from '@/utils/dateTime';
import { formatMedicationItem, formatMedicationsSummary } from '@/utils/medicationUtils';

export interface GlucoseStats {
  count: number;
  average: number | null;
  min: number | null;
  max: number | null;
  lowCount: number;
  targetCount: number;
  elevatedCount: number;
  highCount: number;
}

export function computeGlucoseStats(
  readings: Reading[],
  thresholds: GlucoseThresholds = DEFAULT_PET_PROFILE.thresholds
): GlucoseStats {
  if (readings.length === 0) {
    return {
      count: 0,
      average: null,
      min: null,
      max: null,
      lowCount: 0,
      targetCount: 0,
      elevatedCount: 0,
      highCount: 0,
    };
  }

  let sum = 0;
  let min = readings[0].glucoseMgDl;
  let max = readings[0].glucoseMgDl;
  let lowCount = 0;
  let targetCount = 0;
  let elevatedCount = 0;
  let highCount = 0;

  for (const r of readings) {
    const val = r.glucoseMgDl;
    sum += val;
    if (val < min) min = val;
    if (val > max) max = val;

    const level = classifyGlucose(val, thresholds);
    if (level === 'low') lowCount++;
    else if (level === 'target') targetCount++;
    else if (level === 'elevated') elevatedCount++;
    else highCount++;
  }

  return {
    count: readings.length,
    average: Math.round(sum / readings.length),
    min,
    max,
    lowCount,
    targetCount,
    elevatedCount,
    highCount,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an Excel/Google-Sheets compatible UTF-8 BOM CSV file string.
 */
export function buildCsvContent(readings: Reading[]): string {
  const header = ['Data', 'Horário', 'Glicemia (mg/dL)', 'Medicações', 'Observações'];
  const sorted = [...readings].sort((a, b) => a.measuredAt - b.measuredAt);

  const lines = [
    header.map(escapeCsvCell).join(','),
    ...sorted.map((r) =>
      [
        formatDateShortPtBr(r.date),
        r.time,
        r.glucoseMgDl,
        formatMedicationsSummary(r.medications),
        r.notes,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  return `\uFEFF${lines.join('\r\n')}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LEVEL_STYLES: Record<GlucoseLevel, { bg: string; color: string; label: string }> = {
  low: { bg: '#FEE2E2', color: '#B91C1C', label: 'Hipoglicemia' },
  target: { bg: '#DCFCE7', color: '#15803D', label: 'Controlada' },
  elevated: { bg: '#FEF3C7', color: '#B45309', label: 'Atenção' },
  high: { bg: '#FFEDD5', color: '#C2410C', label: 'Alta' },
};

/**
 * Generates a clean, print-ready HTML document for veterinary PDF export.
 */
export function buildPdfHtml(
  readings: Reading[],
  petProfile: PetProfile = DEFAULT_PET_PROFILE,
  periodLabel: string = 'Todo o histórico',
  generatedAtMs: number = Date.now()
): string {
  const stats = computeGlucoseStats(readings, petProfile.thresholds);
  const sorted = [...readings].sort((a, b) => a.measuredAt - b.measuredAt);

  const rowsHtml =
    sorted.length === 0
      ? `<tr><td colspan="5" class="empty">Nenhuma medição encontrada neste período.</td></tr>`
      : sorted
          .map((r) => {
            const level = classifyGlucose(r.glucoseMgDl, petProfile.thresholds);
            const style = LEVEL_STYLES[level];
            const medsHtml =
              r.medications.length === 0
                ? '<span class="muted">—</span>'
                : r.medications
                    .map(
                      (m) => `<span class="med-pill">${escapeHtml(formatMedicationItem(m))}</span>`
                    )
                    .join('');
            const notesHtml = r.notes.trim()
              ? escapeHtml(r.notes.trim())
              : '<span class="muted">—</span>';

            return `
              <tr>
                <td class="nowrap">${escapeHtml(formatDateShortPtBr(r.date))}</td>
                <td class="nowrap">${escapeHtml(r.time)}</td>
                <td class="nowrap">
                  <span class="glucose-badge" style="background:${style.bg};color:${style.color};">
                    ${r.glucoseMgDl} mg/dL
                  </span>
                </td>
                <td><div class="meds-wrap">${medsHtml}</div></td>
                <td>${notesHtml}</td>
              </tr>`;
          })
          .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Relatório de Glicemia — ${escapeHtml(petProfile.name)}</title>
  <style>
    @page {
      size: A4;
      margin: 14mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0F172A;
      margin: 0;
      padding: 16px;
      background: #FFFFFF;
    }
    .header {
      display: table;
      width: 100%;
      border-bottom: 2px solid #0D9488;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .header-left {
      display: table-cell;
      vertical-align: bottom;
    }
    .header-right {
      display: table-cell;
      vertical-align: bottom;
      text-align: right;
      font-size: 11px;
      color: #64748B;
    }
    h1 {
      margin: 0;
      font-size: 21px;
      color: #0F766E;
    }
    .subtitle {
      margin: 4px 0 0;
      font-size: 13px;
      color: #475569;
    }
    .stats-table {
      display: table;
      width: 100%;
      border-collapse: separate;
      border-spacing: 8px 0;
      margin: 0 -8px 14px -8px;
    }
    .stat-card {
      display: table-cell;
      width: 25%;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 10px 12px;
      vertical-align: top;
    }
    .stat-label {
      font-size: 10px;
      color: #64748B;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .stat-value {
      font-size: 17px;
      font-weight: 700;
      color: #0F172A;
      margin-top: 3px;
    }
    .legend {
      font-size: 11px;
      color: #475569;
      margin-bottom: 12px;
    }
    .legend span {
      margin-right: 12px;
      font-weight: 600;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    table.data-table th {
      background: #0F766E;
      color: #FFFFFF;
      text-align: left;
      padding: 8px 9px;
      font-weight: 600;
    }
    table.data-table td {
      border-bottom: 1px solid #E2E8F0;
      padding: 7px 9px;
      vertical-align: top;
    }
    table.data-table tr {
      page-break-inside: avoid;
    }
    table.data-table tr:nth-child(even) td {
      background: #F8FAFC;
    }
    .nowrap { white-space: nowrap; }
    .glucose-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-weight: 700;
      font-size: 11px;
    }
    .meds-wrap {
      line-height: 1.6;
    }
    .med-pill {
      display: inline-block;
      background: #F0FDFA;
      border: 1px solid #99F6E4;
      color: #115E59;
      border-radius: 5px;
      padding: 1px 6px;
      margin: 0 4px 3px 0;
      font-size: 10.5px;
      font-weight: 600;
    }
    .muted { color: #94A3B8; }
    .empty {
      text-align: center;
      color: #64748B;
      padding: 24px;
    }
    .footer {
      margin-top: 16px;
      font-size: 10px;
      color: #94A3B8;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      <h1>Relatório de Glicemia — ${escapeHtml(petProfile.name)}</h1>
      <p class="subtitle">Período: ${escapeHtml(periodLabel)}</p>
    </div>
    <div class="header-right">
      Gerado em ${escapeHtml(formatDateTimePtBr(generatedAtMs))}<br />
      App Glicemia ${escapeHtml(petProfile.name)}
    </div>
  </div>

  <div class="stats-table">
    <div class="stat-card">
      <div class="stat-label">Total de medições</div>
      <div class="stat-value">${stats.count}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Média</div>
      <div class="stat-value">${stats.average !== null ? `${stats.average} mg/dL` : '—'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Mínima</div>
      <div class="stat-value">${stats.min !== null ? `${stats.min} mg/dL` : '—'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Máxima</div>
      <div class="stat-value">${stats.max !== null ? `${stats.max} mg/dL` : '—'}</div>
    </div>
  </div>

  <div class="legend">
    Faixas:
    <span style="color:#B91C1C;">● &le; ${petProfile.thresholds.lowMax} mg/dL (Hipoglicemia)</span>
    <span style="color:#15803D;">● ${petProfile.thresholds.lowMax + 1}–${petProfile.thresholds.targetMax} mg/dL (Controlada)</span>
    <span style="color:#B45309;">● ${petProfile.thresholds.targetMax + 1}–${petProfile.thresholds.elevatedMax} mg/dL (Atenção)</span>
    <span style="color:#C2410C;">● &gt; ${petProfile.thresholds.elevatedMax} mg/dL (Alta)</span>
  </div>

  <table class="data-table">
    <thead>
      <tr>
        <th>Data</th>
        <th>Hora</th>
        <th>Glicemia</th>
        <th>Medicações</th>
        <th>Observações</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    Documento gerado para acompanhamento veterinário · Valores em mg/dL
  </div>
</body>
</html>`;
}
