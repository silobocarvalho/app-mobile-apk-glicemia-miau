import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { GLUCOSE_LEVEL_META } from '@/theme/colors';
import { classifyGlucose, GlucoseThresholds } from '@/types/models';

interface GlucoseBadgeProps {
  value: number;
  thresholds: GlucoseThresholds;
  showLabel?: boolean;
  size?: 'sm' | 'md';
}

export function GlucoseBadge({
  value,
  thresholds,
  showLabel = false,
  size = 'md',
}: GlucoseBadgeProps) {
  const level = classifyGlucose(value, thresholds);
  const meta = GLUCOSE_LEVEL_META[level];

  return (
    <View
      style={[
        styles.container,
        size === 'sm' ? styles.containerSm : styles.containerMd,
        { backgroundColor: meta.bg, borderColor: meta.border },
      ]}
    >
      <Text
        style={[
          styles.value,
          size === 'sm' ? styles.valueSm : styles.valueMd,
          { color: meta.text },
        ]}
      >
        {value} <Text style={styles.unit}>mg/dL</Text>
      </Text>
      {showLabel ? (
        <Text style={[styles.levelLabel, { color: meta.text }]}>{meta.label}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  containerMd: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  containerSm: {
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  value: {
    fontWeight: '800',
  },
  valueMd: {
    fontSize: 18,
  },
  valueSm: {
    fontSize: 13,
  },
  unit: {
    fontSize: 11,
    fontWeight: '600',
  },
  levelLabel: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
});
