import { AlertCircle, CheckCircle2, Clock, StickyNote } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GlucoseBadge } from '@/components/GlucoseBadge';
import { COLORS } from '@/theme/colors';
import { GlucoseThresholds, Reading } from '@/types/models';
import { formatMedicationItem } from '@/utils/medicationUtils';

interface ReadingCardProps {
  reading: Reading;
  thresholds: GlucoseThresholds;
  expandNotes?: boolean;
  onPress: () => void;
}

export function ReadingCard({
  reading,
  thresholds,
  expandNotes = false,
  onPress,
}: ReadingCardProps) {
  const renderSyncIcon = () => {
    if (reading.syncStatus === 'synced') {
      return <CheckCircle2 size={14} color={COLORS.success} />;
    }
    if (reading.syncStatus === 'error') {
      return <AlertCircle size={14} color={COLORS.danger} />;
    }
    return <Clock size={14} color={COLORS.warning} />;
  };

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Medição ${reading.glucoseMgDl} mg/dL às ${reading.time}`}
    >
      <View style={styles.topRow}>
        <View style={styles.timeRow}>
          <Text style={styles.timeText}>{reading.time}</Text>
          {renderSyncIcon()}
        </View>
        <GlucoseBadge value={reading.glucoseMgDl} thresholds={thresholds} />
      </View>

      {reading.medications.length > 0 ? (
        <View style={styles.medsRow}>
          {reading.medications.map((med) => (
            <View key={med.id} style={styles.medChip}>
              <Text style={styles.medChipText}>{formatMedicationItem(med)}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.noMedText}>Sem medicações registradas</Text>
      )}

      {reading.notes.trim().length > 0 ? (
        <View style={styles.notesRow}>
          <StickyNote size={13} color={COLORS.textMuted} style={styles.notesIcon} />
          <Text style={styles.notesText} numberOfLines={expandNotes ? undefined : 2}>
            {reading.notes.trim()}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timeText: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.text,
  },
  medsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  medChip: {
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  medChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  noMedText: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontStyle: 'italic',
  },
  notesRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: COLORS.background,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  notesIcon: {
    marginTop: 2,
  },
  notesText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
});
