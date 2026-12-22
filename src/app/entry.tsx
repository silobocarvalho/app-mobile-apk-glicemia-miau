import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Calendar, Clock, Plus, RotateCcw, Save, Trash2 } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GlucoseBadge } from '@/components/GlucoseBadge';
import { MedicationBoxItem } from '@/components/MedicationBoxItem';
import { useApp } from '@/context/AppContext';
import { COLORS } from '@/theme/colors';
import { MedicationEntry } from '@/types/models';
import {
  formatDateShortPtBr,
  isoDateAndTimeToDate,
  toIsoDate,
  toTimeString,
} from '@/utils/dateTime';
import {
  cloneMedications,
  normalizeMedicationKey,
  sanitizeMedications,
} from '@/utils/medicationUtils';
import { generateId } from '@/utils/uuid';

const QUICK_NOTES = [
  'Trocado tiras medicação',
  'Comeu bem',
  'Mudança de dose',
  'Jejum',
];

export default function EntryScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = Boolean(id);

  const { readings, presets, petProfile, addReading, editReading, removeReading } = useApp();

  const existingReading = useMemo(
    () => (id ? readings.find((r) => r.id === id) ?? null : null),
    [id, readings]
  );

  const latestReading = readings[0] ?? null;

  const [glucoseText, setGlucoseText] = useState('');
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [time, setTime] = useState(() => toTimeString(new Date()));
  const [medications, setMedications] = useState<MedicationEntry[]>([]);
  const [notes, setNotes] = useState('');
  const [prefilledFromLast, setPrefilledFromLast] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerMode, setPickerMode] = useState<'date' | 'time' | null>(null);

  useEffect(() => {
    if (initialized) return;

    if (isEditing && existingReading) {
      setGlucoseText(String(existingReading.glucoseMgDl));
      setDate(existingReading.date);
      setTime(existingReading.time);
      setMedications(cloneMedications(existingReading.medications));
      setNotes(existingReading.notes);
      setPrefilledFromLast(false);
      setInitialized(true);
      return;
    }

    if (!isEditing) {
      const now = new Date();
      setDate(toIsoDate(now));
      setTime(toTimeString(now));

      if (latestReading && latestReading.medications.length > 0) {
        setMedications(cloneMedications(latestReading.medications));
        setPrefilledFromLast(true);
      } else {
        const activePresets = presets.filter((p) => p.active);
        if (activePresets.length > 0) {
          setMedications(
            activePresets.map((p) => ({
              id: generateId(),
              name: p.name,
              dose: p.defaultDose,
            }))
          );
          setPrefilledFromLast(false);
        } else {
          setMedications([{ id: generateId(), name: '', dose: '' }]);
        }
      }
      setInitialized(true);
    }
  }, [existingReading, initialized, isEditing, latestReading, presets]);

  const parsedGlucose = useMemo(() => {
    const num = Number.parseInt(glucoseText.replace(/\D/g, ''), 10);
    return Number.isFinite(num) && num > 0 ? num : null;
  }, [glucoseText]);

  const availablePresets = useMemo(() => {
    const usedKeys = new Set(medications.map((m) => normalizeMedicationKey(m.name)));
    return presets.filter(
      (p) => p.active && !p.deletedAt && !usedKeys.has(normalizeMedicationKey(p.name))
    );
  }, [medications, presets]);

  const handleChangeMedName = (medId: string, name: string) => {
    setMedications((prev) => prev.map((m) => (m.id === medId ? { ...m, name } : m)));
  };

  const handleChangeMedDose = (medId: string, dose: string) => {
    setMedications((prev) => prev.map((m) => (m.id === medId ? { ...m, dose } : m)));
  };

  const handleRemoveMed = (medId: string) => {
    setMedications((prev) => prev.filter((m) => m.id !== medId));
  };

  const handleAddEmptyMed = () => {
    setMedications((prev) => [...prev, { id: generateId(), name: '', dose: '' }]);
  };

  const handleAddPresetMed = (name: string, defaultDose: string) => {
    setMedications((prev) => [...prev, { id: generateId(), name, dose: defaultDose }]);
  };

  const handleClearMeds = () => {
    setMedications([]);
    setPrefilledFromLast(false);
  };

  const handleRepeatLast = () => {
    if (!latestReading) return;
    setMedications(cloneMedications(latestReading.medications));
    setPrefilledFromLast(true);
  };

  const handleAppendNote = (tag: string) => {
    setNotes((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return tag;
      if (trimmed.toLowerCase().includes(tag.toLowerCase())) return prev;
      return `${trimmed}; ${tag}`;
    });
  };

  const handlePickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') {
      setPickerMode(null);
    }
    if (event.type === 'dismissed' || !selected) return;

    if (pickerMode === 'date') {
      setDate(toIsoDate(selected));
    } else if (pickerMode === 'time') {
      setTime(toTimeString(selected));
    }
  };

  const handleSave = async () => {
    if (parsedGlucose === null || parsedGlucose < 10 || parsedGlucose > 1200) {
      Alert.alert(
        'Valor inválido',
        'Informe o valor da glicemia em mg/dL (entre 10 e 1200).'
      );
      return;
    }

    const cleanMeds = sanitizeMedications(medications);
    setSaving(true);
    try {
      const payload = {
        date,
        time,
        glucoseMgDl: parsedGlucose,
        medications: cleanMeds,
        notes: notes.trim(),
      };

      if (isEditing && id) {
        await editReading(id, payload);
      } else {
        await addReading(payload);
      }

      try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {
        // Haptics optional on unsupported devices
      }
      router.back();
    } catch (err) {
      Alert.alert(
        'Erro ao salvar',
        err instanceof Error ? err.message : 'Não foi possível salvar a medição.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!id) return;
    Alert.alert(
      'Excluir medição',
      'Tem certeza que deseja excluir esta medição? A exclusão também será sincronizada na nuvem.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeReading(id);
              router.back();
            } catch (err) {
              Alert.alert(
                'Erro',
                err instanceof Error ? err.message : 'Falha ao excluir medição.'
              );
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: isEditing ? 'Editar Medição' : 'Nova Medição',
        }}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Glucose input */}
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>Glicemia (mg/dL)</Text>
              {parsedGlucose !== null ? (
                <GlucoseBadge
                  value={parsedGlucose}
                  thresholds={petProfile.thresholds}
                  size="sm"
                  showLabel
                />
              ) : null}
            </View>
            <View style={styles.glucoseInputWrap}>
              <TextInput
                value={glucoseText}
                onChangeText={(text) => setGlucoseText(text.replace(/[^0-9]/g, ''))}
                placeholder="Ex.: 185"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="number-pad"
                maxLength={4}
                autoFocus={!isEditing}
                style={styles.glucoseInput}
              />
              <Text style={styles.glucoseUnit}>mg/dL</Text>
            </View>
          </View>

          {/* Date and Time */}
          <View style={styles.dateTimeRow}>
            <Pressable
              onPress={() => setPickerMode('date')}
              style={styles.dateTimeCard}
            >
              <Calendar size={18} color={COLORS.primaryDark} />
              <View>
                <Text style={styles.miniLabel}>Data</Text>
                <Text style={styles.dateTimeValue}>{formatDateShortPtBr(date)}</Text>
              </View>
            </Pressable>

            <Pressable
              onPress={() => setPickerMode('time')}
              style={styles.dateTimeCard}
            >
              <Clock size={18} color={COLORS.primaryDark} />
              <View>
                <Text style={styles.miniLabel}>Horário</Text>
                <Text style={styles.dateTimeValue}>{time}</Text>
              </View>
            </Pressable>
          </View>

          {pickerMode ? (
            <DateTimePicker
              value={isoDateAndTimeToDate(date, time)}
              mode={pickerMode}
              is24Hour
              display="default"
              onChange={handlePickerChange}
            />
          ) : null}

          {/* Individual Medication Boxes */}
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionLabel}>Medicações</Text>
                <Text style={styles.sectionHint}>
                  Cada medicação fica em sua própria caixinha
                </Text>
              </View>
              <View style={styles.medHeaderActions}>
                {!isEditing && latestReading && latestReading.medications.length > 0 ? (
                  <Pressable onPress={handleRepeatLast} style={styles.textBtn}>
                    <RotateCcw size={13} color={COLORS.primaryDark} />
                    <Text style={styles.textBtnLabel}>Repetir última</Text>
                  </Pressable>
                ) : null}
                {medications.length > 0 ? (
                  <Pressable onPress={handleClearMeds} style={styles.clearBtn}>
                    <Text style={styles.clearBtnLabel}>Limpar</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {prefilledFromLast ? (
              <View style={styles.prefillBanner}>
                <Text style={styles.prefillText}>
                  Preenchido com as medicações da última medição — ajuste só o que mudou.
                </Text>
              </View>
            ) : null}

            <View style={styles.medsList}>
              {medications.map((med, index) => (
                <MedicationBoxItem
                  key={med.id}
                  index={index}
                  item={med}
                  onChangeName={handleChangeMedName}
                  onChangeDose={handleChangeMedDose}
                  onRemove={handleRemoveMed}
                />
              ))}
            </View>

            {availablePresets.length > 0 ? (
              <View style={styles.presetsWrap}>
                <Text style={styles.miniLabel}>Adicionar rápido:</Text>
                <View style={styles.chipsRow}>
                  {availablePresets.map((preset) => (
                    <Pressable
                      key={preset.id}
                      onPress={() => handleAddPresetMed(preset.name, preset.defaultDose)}
                      style={styles.presetChip}
                    >
                      <Plus size={13} color={COLORS.primaryDark} />
                      <Text style={styles.presetChipText}>
                        {preset.defaultDose
                          ? `${preset.name} (${preset.defaultDose})`
                          : preset.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            <Pressable onPress={handleAddEmptyMed} style={styles.addMedBtn}>
              <Plus size={18} color={COLORS.primaryDark} />
              <Text style={styles.addMedBtnText}>Adicionar outra medicação</Text>
            </Pressable>
          </View>

          {/* General Notes */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Observações gerais</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Ex.: trocado tiras medicação, comeu bem, mudança de dose..."
              placeholderTextColor={COLORS.textMuted}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              style={styles.notesInput}
            />
            <View style={styles.chipsRow}>
              {QUICK_NOTES.map((tag) => (
                <Pressable
                  key={tag}
                  onPress={() => handleAppendNote(tag)}
                  style={styles.noteTagChip}
                >
                  <Text style={styles.noteTagText}>+ {tag}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Primary Actions */}
          <Pressable
            onPress={handleSave}
            disabled={saving}
            style={({ pressed }) => [
              styles.saveBtn,
              saving && styles.saveBtnDisabled,
              pressed && { opacity: 0.9 },
            ]}
          >
            <Save size={20} color={COLORS.textInverse} />
            <Text style={styles.saveBtnText}>
              {saving ? 'Salvando...' : isEditing ? 'Salvar Alterações' : 'Salvar Medição'}
            </Text>
          </Pressable>

          {isEditing ? (
            <Pressable onPress={handleDelete} style={styles.deleteBtn}>
              <Trash2 size={17} color={COLORS.danger} />
              <Text style={styles.deleteBtnText}>Excluir esta medição</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 18,
    paddingBottom: 40,
  },
  section: {
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.text,
  },
  sectionHint: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 1,
  },
  glucoseInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  glucoseInput: {
    flex: 1,
    fontSize: 38,
    fontWeight: '800',
    color: COLORS.text,
    padding: 0,
  },
  glucoseUnit: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  dateTimeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  dateTimeCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  miniLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  dateTimeValue: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 1,
  },
  medHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
  },
  textBtnLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  clearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
  },
  clearBtnLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  prefillBanner: {
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  prefillText: {
    fontSize: 12,
    color: COLORS.primaryDark,
    fontWeight: '600',
  },
  medsList: {
    gap: 10,
  },
  presetsWrap: {
    gap: 6,
    marginTop: 2,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  addMedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 12,
    marginTop: 2,
  },
  addMedBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  notesInput: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.text,
    minHeight: 88,
  },
  noteTagChip: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  noteTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    paddingVertical: 16,
    marginTop: 4,
  },
  saveBtnDisabled: {
    opacity: 0.65,
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textInverse,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerSoft,
    borderRadius: 14,
    paddingVertical: 13,
  },
  deleteBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.danger,
  },
});
