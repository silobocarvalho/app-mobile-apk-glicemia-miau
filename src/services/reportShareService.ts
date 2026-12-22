import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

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

function buildReportFilename(petName: string, periodLabel: string, ext: 'pdf' | 'csv'): string {
  return `glicemia-${safeSlug(petName) || 'pet'}-${safeSlug(periodLabel) || 'historico'}-${toIsoDate(
    new Date()
  )}.${ext}`;
}

function openHtmlPrintOnWeb(html: string): void {
  if (typeof window === 'undefined') {
    throw new Error('Impressão não disponível neste ambiente.');
  }
  const win = window.open('', '_blank');
  if (!win) {
    throw new Error('Permita pop-ups no navegador para gerar o PDF.');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 300);
}

function downloadCsvOnWeb(csvContent: string, fileName: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') {
    throw new Error('Download não disponível neste ambiente.');
  }
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function printPdfReport(
  readings: Reading[],
  petProfile: PetProfile,
  periodLabel: string
): Promise<void> {
  const html = buildPdfHtml(readings, petProfile, periodLabel);
  if (Platform.OS === 'web') {
    openHtmlPrintOnWeb(html);
    return;
  }
  await Print.printAsync({ html });
}

export async function sharePdfReport(
  readings: Reading[],
  petProfile: PetProfile,
  periodLabel: string
): Promise<void> {
  const html = buildPdfHtml(readings, petProfile, periodLabel);

  if (Platform.OS === 'web') {
    openHtmlPrintOnWeb(html);
    return;
  }

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    await Print.printAsync({ html });
    return;
  }

  const fileName = buildReportFilename(petProfile.name, periodLabel, 'pdf');
  const destFile = new File(Paths.cache, fileName);

  try {
    // Request base64 so we write into Expo's experience-scoped Paths.cache directory,
    // avoiding Expo Go's Android FileProvider permission errors on context.cacheDir/Print/.
    const result = await Print.printToFileAsync({ html, base64: true });

    if (result?.base64) {
      destFile.create({ overwrite: true });
      await destFile.write(result.base64, { encoding: 'base64' });
    } else if (result?.uri) {
      const sourceFile = new File(result.uri);
      await sourceFile.copy(destFile, { overwrite: true });
    } else {
      throw new Error('O gerador de PDF não retornou o arquivo.');
    }

    await Sharing.shareAsync(destFile.uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Relatório de Glicemia — ${petProfile.name}`,
      UTI: 'com.adobe.pdf',
    });
  } catch {
    // Fallback to Android/iOS native Print dialog ("Salvar como PDF")
    await Print.printAsync({ html });
  }
}

export async function shareCsvReport(
  readings: Reading[],
  petProfile: PetProfile,
  periodLabel: string
): Promise<void> {
  const csvContent = buildCsvContent(readings);
  const fileName = buildReportFilename(petProfile.name, periodLabel, 'csv');

  if (Platform.OS === 'web') {
    downloadCsvOnWeb(csvContent, fileName);
    return;
  }

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Compartilhamento não disponível neste dispositivo.');
  }

  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(csvContent);

  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle: `Planilha CSV — ${petProfile.name}`,
    UTI: 'public.comma-separated-values-text',
  });
}
