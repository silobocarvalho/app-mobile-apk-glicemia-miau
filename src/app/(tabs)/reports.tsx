import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import {
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  Printer,
  Share2,
  Upload,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useApp } from '@/context/AppContext';
import { getExistingDedupeKeys } from '@/db/readingsRepository';
import {
  printPdfReport,
  shareCsvReport,
  sharePdfReport,
} from '@/services/reportShareService';
import { COLORS } from '@/theme/colors';
import { CsvImportPreview } from '@/types/models';
import { daysAgoIsoDate, formatDateShortPtBr } from '@/utils/dateTime';
import { formatMedicationsSummary } from '@/utils/medicationUtils';
import { computeGlucoseStats } from '@/utils/reportFormatter';
import { parseGoogleSheetsCsv } from '@/utils/sheetsImporter';

type PeriodKey = '7d' | '15d' | '30d' | 'all';

const PERIODS: { key: PeriodKey; label: string; days?: number }[] = [
  { key: '7d', label: '7 dias', days: 6 },
  { key: '15d', label: '15 dias', days: 14 },
  { key: '30d', label: '30 dias', days: 29 },
  { key: 'all', label: 'Tudo' },
];

export default function ReportsScreen() {
  const { readings, petProfile, importReadingsBatch } = useApp();
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [exportingType, setExportingType] = useState<'pdf' | 'print' | 'csv' | null>(null);
  const [importing, setImporting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<CsvImportPreview | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedCsv, setPastedCsv] = useState('');

  const activePeriod = PERIODS.find((p) => p.key === period) ?? PERIODS[3];

  const filteredReadings = useMemo(() => {
    if (!activePeriod.days) return readings;
    const cutoff = daysAgoIsoDate(activePeriod.days);
    return readings.filter((r) => r.date >= cutoff);
  }, [activePeriod.days, readings]);

  const stats = useMemo(
    () => computeGlucoseStats(filteredReadings, petProfile.thresholds),
    [filteredReadings, petProfile.thresholds]
  );

  const handleExportPdf = async () => {
    if (filteredReadings.length === 0) {
      Alert.alert('Sem medições', 'Não há medições neste período para gerar o relatório.');
      return;
    }
    setExportingType('pdf');
    try {
      await sharePdfReport(filteredReadings, petProfile, activePeriod.label);
    } catch (err) {
      Alert.alert(
        'Erro ao gerar PDF',
        err instanceof Error ? err.message : 'Tente novamente.'
      );
    } finally {
      setExportingType(null);
    }
  };

  const handlePrintPdf = async () => {
    if (filteredReadings.length === 0) {
      Alert.alert('Sem medições', 'Não há medições neste período para imprimir.');
      return;
    }
    setExportingType('print');
    try {
      await printPdfReport(filteredReadings, petProfile, activePeriod.label);
    } catch (err) {
      Alert.alert(
        'Erro ao abrir impressão',
        err instanceof Error ? err.message : 'Tente novamente.'
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleExportCsv = async () => {
    if (filteredReadings.length === 0) {
      Alert.alert('Sem medições', 'Não há medições neste período para exportar.');
      return;
    }
    setExportingType('csv');
    try {
      await shareCsvReport(filteredReadings, petProfile, activePeriod.label);
    } catch (err) {
      Alert.alert(
        'Erro ao exportar CSV',
        err instanceof Error ? err.message : 'Tente novamente.'
      );
    } finally {
      setExportingType(null);
    }
  };

  const readPickedAssetText = async (
    asset: DocumentPicker.DocumentPickerAsset
  ): Promise<string> => {
    // Web returns a native browser File object
    if (asset.file && typeof asset.file.text === 'function') {
      return await asset.file.text();
    }
    try {
      const file = new File(asset.uri);
      return await file.text();
    } catch {
      const response = await fetch(asset.uri);
      if (!response.ok) {
        throw new Error(`Não foi possível ler o arquivo selecionado (status ${response.status}).`);
      }
      return await response.text();
    }
  };

  const handlePickCsv = async () => {
    try {
      // On Android, copyToCacheDirectory: true copies to context.cacheDir/DocumentPicker/
      // which is outside Expo Go's experience-scoped FileSystem sandbox and fails with
      // "Missing read permission". Keeping it false returns the granted SAF content:// URI.
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
        copyToCacheDirectory: Platform.OS === 'ios',
      });
      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const csvText = await readPickedAssetText(asset);
      const existingKeys = await getExistingDedupeKeys();
      const preview = parseGoogleSheetsCsv(csvText, existingKeys);

      setSelectedFileName(asset.name);
      setImportPreview(preview);
    } catch (err) {
      Alert.alert(
        'Erro ao ler arquivo',
        err instanceof Error ? err.message : 'Verifique se selecionou um arquivo .csv válido.'
      );
    }
  };

  const handleAnalyzePastedCsv = async () => {
    if (!pastedCsv.trim()) {
      Alert.alert('Texto vazio', 'Cole o conteúdo do CSV antes de analisar.');
      return;
    }
    try {
      const existingKeys = await getExistingDedupeKeys();
      const preview = parseGoogleSheetsCsv(pastedCsv, existingKeys);
      setSelectedFileName('texto-colado.csv');
      setImportPreview(preview);
      setShowPasteBox(false);
    } catch (err) {
      Alert.alert(
        'Erro ao analisar CSV',
        err instanceof Error ? err.message : 'Verifique o conteúdo colado.'
      );
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.validReadings.length === 0) return;
    setImporting(true);
    try {
      const count = await importReadingsBatch(
        importPreview.validReadings,
        importPreview.discoveredPresets
      );
      setImportPreview(null);
      setSelectedFileName(null);
      Alert.alert(
        'Importação concluída',
        `${count} mediç${count === 1 ? 'ão importada' : 'ões importadas'} com sucesso e salvas no celular!`
      );
    } catch (err) {
      Alert.alert(
        'Erro ao importar',
        err instanceof Error ? err.message : 'Não foi possível salvar os registros importados.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.pageTitle}>Relatórios e Importação</Text>
        <Text style={styles.pageSubtitle}>
          Compartilhe o histórico do {petProfile.name} com o veterinário ou importe sua
          planilha.
        </Text>

        {/* Export Card */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Share2 size={18} color={COLORS.primaryDark} />
            <Text style={styles.cardTitle}>Exportar para o veterinário</Text>
          </View>

          <View style={styles.periodRow}>
            {PERIODS.map((item) => {
              const active = item.key === period;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setPeriod(item.key)}
                  style={[styles.periodChip, active && styles.periodChipActive]}
                >
                  <Text style={[styles.periodChipText, active && styles.periodChipTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.statsBox}>
            <View style={styles.statItem}>
              <Text style={styles.statVal}>{stats.count}</Text>
              <Text style={styles.statLbl}>Medições</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statVal}>{stats.average ?? '—'}</Text>
              <Text style={styles.statLbl}>Média</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statVal}>{stats.min ?? '—'}</Text>
              <Text style={styles.statLbl}>Mín</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statVal}>{stats.max ?? '—'}</Text>
              <Text style={styles.statLbl}>Máx</Text>
            </View>
          </View>

          <Pressable
            onPress={handleExportPdf}
            disabled={exportingType !== null}
            style={styles.primaryBtn}
          >
            {exportingType === 'pdf' ? (
              <ActivityIndicator color={COLORS.textInverse} />
            ) : (
              <FileText size={18} color={COLORS.textInverse} />
            )}
            <Text style={styles.primaryBtnText}>Compartilhar PDF (WhatsApp)</Text>
          </Pressable>

          <Pressable
            onPress={handlePrintPdf}
            disabled={exportingType !== null}
            style={styles.secondaryBtn}
          >
            {exportingType === 'print' ? (
              <ActivityIndicator color={COLORS.primaryDark} />
            ) : (
              <Printer size={18} color={COLORS.primaryDark} />
            )}
            <Text style={styles.secondaryBtnText}>Imprimir / Salvar PDF</Text>
          </Pressable>

          <Pressable
            onPress={handleExportCsv}
            disabled={exportingType !== null}
            style={styles.secondaryBtn}
          >
            {exportingType === 'csv' ? (
              <ActivityIndicator color={COLORS.primaryDark} />
            ) : (
              <FileSpreadsheet size={18} color={COLORS.primaryDark} />
            )}
            <Text style={styles.secondaryBtnText}>Exportar planilha CSV</Text>
          </Pressable>
        </View>

        {/* Import Card */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Upload size={18} color={COLORS.primaryDark} />
            <Text style={styles.cardTitle}>Importar do Google Sheets</Text>
          </View>
          <Text style={styles.helperText}>
            No Google Sheets, toque em Arquivo → Fazer download → Valores separados por
            vírgula (.csv). O app reconhece automaticamente a planilha completa (mesmo com
            colunas extras) e move informações adicionais para Observações.
          </Text>

          <Pressable onPress={handlePickCsv} style={styles.secondaryBtn}>
            <FileSpreadsheet size={18} color={COLORS.primaryDark} />
            <Text style={styles.secondaryBtnText}>Selecionar arquivo CSV</Text>
          </Pressable>

          <Pressable
            onPress={() => setShowPasteBox((prev) => !prev)}
            style={styles.pasteToggleBtn}
          >
            <ClipboardPaste size={15} color={COLORS.textSecondary} />
            <Text style={styles.pasteToggleText}>
              {showPasteBox ? 'Ocultar campo de texto' : 'Ou colar conteúdo CSV'}
            </Text>
          </Pressable>

          {showPasteBox ? (
            <View style={styles.pasteBox}>
              <TextInput
                value={pastedCsv}
                onChangeText={setPastedCsv}
                placeholder="Cole aqui o texto do seu arquivo .csv..."
                placeholderTextColor={COLORS.textMuted}
                multiline
                numberOfLines={5}
                textAlignVertical="top"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.pasteInput}
              />
              <Pressable onPress={handleAnalyzePastedCsv} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Analisar CSV colado</Text>
              </Pressable>
            </View>
          ) : null}

          {importPreview ? (
            <View style={styles.previewBox}>
              <Text style={styles.previewTitle}>
                Prévia: {selectedFileName ?? 'planilha.csv'}
              </Text>
              <Text style={styles.previewLine}>
                • <Text style={styles.bold}>{importPreview.validReadings.length}</Text>{' '}
                medições válidas prontas para importar
              </Text>
              <Text style={styles.previewLine}>
                • {importPreview.skippedEmptyRows} linhas em branco ignoradas
              </Text>
              <Text style={styles.previewLine}>
                • {importPreview.duplicateRows} duplicatas já existentes ignoradas
              </Text>
              {importPreview.invalidRows.length > 0 ? (
                <Text style={[styles.previewLine, { color: COLORS.danger }]}>
                  • {importPreview.invalidRows.length} linha(s) com erro ignorada(s)
                </Text>
              ) : null}

              {importPreview.validReadings.slice(0, 3).map((r, idx) => (
                <View key={`${r.date}-${r.time}-${idx}`} style={styles.sampleRow}>
                  <Text style={styles.sampleTop}>
                    {formatDateShortPtBr(r.date)} · {r.time} — {r.glucoseMgDl} mg/dL
                  </Text>
                  <Text style={styles.sampleMeds} numberOfLines={2}>
                    {formatMedicationsSummary(r.medications) || 'Sem medicações'}
                  </Text>
                  {r.notes ? (
                    <Text style={styles.sampleNotes} numberOfLines={2}>
                      Obs.: {r.notes}
                    </Text>
                  ) : null}
                </View>
              ))}

              <View style={styles.previewActions}>
                <Pressable
                  onPress={() => {
                    setImportPreview(null);
                    setSelectedFileName(null);
                  }}
                  style={styles.cancelBtn}
                >
                  <Text style={styles.cancelBtnText}>Cancelar</Text>
                </Pressable>
                <Pressable
                  onPress={handleConfirmImport}
                  disabled={importing || importPreview.validReadings.length === 0}
                  style={[
                    styles.confirmBtn,
                    (importing || importPreview.validReadings.length === 0) && {
                      opacity: 0.5,
                    },
                  ]}
                >
                  {importing ? (
                    <ActivityIndicator color={COLORS.textInverse} size="small" />
                  ) : (
                    <CheckCircle2 size={16} color={COLORS.textInverse} />
                  )}
                  <Text style={styles.confirmBtnText}>Confirmar importação</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.text,
  },
  pageSubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: -6,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.text,
  },
  periodRow: {
    flexDirection: 'row',
    gap: 8,
  },
  periodChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
  },
  periodChipActive: {
    backgroundColor: COLORS.primary,
  },
  periodChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  periodChipTextActive: {
    color: COLORS.textInverse,
  },
  statsBox: {
    flexDirection: 'row',
    backgroundColor: COLORS.background,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
  statVal: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.text,
  },
  statLbl: {
    fontSize: 11,
    color: COLORS.textMuted,
    fontWeight: '600',
    marginTop: 2,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textInverse,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    paddingVertical: 13,
    borderRadius: 12,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  helperText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  previewBox: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  previewTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 2,
  },
  previewLine: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  bold: {
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
  sampleRow: {
    backgroundColor: COLORS.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
    marginTop: 4,
  },
  sampleTop: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text,
  },
  sampleMeds: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  sampleNotes: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
    fontStyle: 'italic',
  },
  previewActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  confirmBtn: {
    flex: 1.6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    borderRadius: 10,
  },
  confirmBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textInverse,
  },
  pasteToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  pasteToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  pasteBox: {
    gap: 8,
  },
  pasteInput: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 12,
    color: COLORS.text,
    minHeight: 110,
  },
});
