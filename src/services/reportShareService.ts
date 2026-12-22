import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { PetProfile, Reading } from '@/types/models';
import { toIsoDate } from '@/utils/dateTime';
import { buildCsvContent, buildPdfHtml } from '@/utils/reportFormatter';

function safeSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function ensureCanShare(): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Compartilhamento não disponível neste dispositivo.');
  }
}

export async function sharePdfReport(
  readings: Reading[],
  petProfile: PetProfile,
  periodLabel: string
): Promise<void> {
  await ensureCanShare();
  const html = buildPdfHtml(readings, petProfile, periodLabel);
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, {
    mimeType: 'application/pdf',
    dialogTitle: `Relatório de Glicemia — ${petProfile.name}`,
    UTI: 'com.adobe.pdf',
  });
}

export async function shareCsvReport(
  readings: Reading[],
  petProfile: PetProfile,
  periodLabel: string
): Promise<void> {
  await ensureCanShare();
  const csvContent = buildCsvContent(readings);
  const fileName = `glicemia-${safeSlug(petProfile.name) || 'pet'}-${safeSlug(periodLabel)}-${toIsoDate(new Date())}.csv`;
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(csvContent);

  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle: `Planilha CSV — ${petProfile.name}`,
    UTI: 'public.comma-separated-values-text',
  });
}
