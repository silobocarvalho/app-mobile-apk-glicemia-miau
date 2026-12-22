import { Pill, X } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { COLORS } from '@/theme/colors';
import { MedicationEntry } from '@/types/models';
import {
  formatInsulinDose,
  isInsulinMedication,
  parseInsulinDoseNumber,
} from '@/utils/medicationUtils';

interface MedicationBoxItemProps {
  index: number;
  item: MedicationEntry;
  onChangeName: (id: string, name: string) => void;
  onChangeDose: (id: string, dose: string) => void;
  onRemove: (id: string) => void;
}

const INSULIN_QUICK_DOSES = [0.5, 1.0, 1.5, 2.0, 2.5];

export function MedicationBoxItem({
  index,
  item,
  onChangeName,
  onChangeDose,
  onRemove,
}: MedicationBoxItemProps) {
  const showInsulinShortcuts = isInsulinMedication(item.name);

  const adjustInsulin = (delta: number) => {
    const current = parseInsulinDoseNumber(item.dose) ?? 0;
    const next = Math.max(0, Math.round((current + delta) * 100) / 100);
    onChangeDose(item.id, formatInsulinDose(next));
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.badgeTitle}>
          <Pill size={14} color={COLORS.primaryDark} />
          <Text style={styles.badgeText}>Medicação {index + 1}</Text>
        </View>
        <Pressable
          onPress={() => onRemove(item.id)}
          hitSlop={10}
          style={({ pressed }) => [styles.removeBtn, pressed && { opacity: 0.6 }]}
          accessibilityLabel={`Remover medicação ${index + 1}`}
        >
          <X size={16} color={COLORS.textMuted} />
        </Pressable>
      </View>

      <View style={styles.inputsRow}>
        <View style={styles.nameCol}>
          <Text style={styles.fieldLabel}>Nome</Text>
          <TextInput
            value={item.name}
            onChangeText={(text) => onChangeName(item.id, text)}
            placeholder="Ex.: Insulina, Dapa, Antifúngico"
            placeholderTextColor={COLORS.textMuted}
            style={styles.input}
            autoCapitalize="sentences"
            returnKeyType="next"
          />
        </View>
        <View style={styles.doseCol}>
          <Text style={styles.fieldLabel}>Dose (opcional)</Text>
          <TextInput
            value={item.dose}
            onChangeText={(text) => onChangeDose(item.id, text)}
            placeholder="Ex.: 1.5 UI"
            placeholderTextColor={COLORS.textMuted}
            style={styles.input}
            returnKeyType="done"
          />
        </View>
      </View>

      {showInsulinShortcuts ? (
        <View style={styles.shortcutsWrap}>
          <View style={styles.quickRow}>
            {INSULIN_QUICK_DOSES.map((doseNum) => {
              const formatted = formatInsulinDose(doseNum);
              const currentNum = parseInsulinDoseNumber(item.dose);
              const isSelected = currentNum !== null && Math.abs(currentNum - doseNum) < 0.001;
              return (
                <Pressable
                  key={doseNum}
                  onPress={() => onChangeDose(item.id, formatted)}
                  style={[styles.dosePill, isSelected && styles.dosePillActive]}
                >
                  <Text style={[styles.dosePillText, isSelected && styles.dosePillTextActive]}>
                    {doseNum.toFixed(1)}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => adjustInsulin(-0.25)} style={styles.stepPill}>
              <Text style={styles.stepPillText}>-0.25</Text>
            </Pressable>
            <Pressable onPress={() => adjustInsulin(0.25)} style={styles.stepPill}>
              <Text style={styles.stepPillText}>+0.25</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  removeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  nameCol: {
    flex: 1.45,
    gap: 4,
  },
  doseCol: {
    flex: 1,
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  input: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 15,
    color: COLORS.text,
  },
  shortcutsWrap: {
    paddingTop: 2,
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  dosePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dosePillActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  dosePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  dosePillTextActive: {
    color: COLORS.textInverse,
  },
  stepPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
});
