import { CloudCheck, CloudOff, CloudUpload, HardDrive, RefreshCw, AlertCircle } from 'lucide-react-native';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { COLORS } from '@/theme/colors';
import { SyncSummary } from '@/types/models';

interface SyncBadgeProps {
  summary: SyncSummary;
  onPress?: () => void;
}

export function SyncBadge({ summary, onPress }: SyncBadgeProps) {
  let label = 'Sincronizado';
  let bg: string = COLORS.successSoft;
  let fg: string = '#15803D';
  let icon: React.ReactNode = <CloudCheck size={14} color={fg} />;

  const isSyncing = summary.state === 'syncing';

  if (isSyncing) {
    label =
      summary.progress && summary.progress.totalToSend > 0
        ? `Enviando ${summary.progress.sentCount}/${summary.progress.totalToSend}`
        : summary.progress?.phase === 'backing_up'
        ? 'Criando backup...'
        : summary.progress?.phase === 'clearing'
        ? 'Limpando nuvem...'
        : 'Sincronizando...';
    bg = COLORS.primarySoft;
    fg = COLORS.primaryDark;
    icon = <ActivityIndicator size="small" color={fg} />;
  } else if (summary.state === 'offline') {
    label =
      summary.pendingCount > 0
        ? `Offline · ${summary.pendingCount} pendente${summary.pendingCount > 1 ? 's' : ''}`
        : 'Offline (local)';
    bg = COLORS.warningSoft;
    fg = '#B45309';
    icon = <CloudOff size={14} color={fg} />;
  } else if (summary.state === 'unconfigured') {
    label = 'Salvo no celular';
    bg = COLORS.surfaceMuted;
    fg = COLORS.textSecondary;
    icon = <HardDrive size={14} color={fg} />;
  } else if (summary.state === 'unauthenticated') {
    label =
      summary.pendingCount > 0
        ? `Local · ${summary.pendingCount} pendente${summary.pendingCount > 1 ? 's' : ''}`
        : 'Conectar nuvem';
    bg = COLORS.surfaceMuted;
    fg = COLORS.textSecondary;
    icon = <CloudUpload size={14} color={fg} />;
  } else if (summary.state === 'error') {
    label =
      summary.pendingCount > 0
        ? `Erro sync · ${summary.pendingCount} pend.`
        : 'Erro ao sincronizar';
    bg = COLORS.dangerSoft;
    fg = COLORS.danger;
    icon = <AlertCircle size={14} color={fg} />;
  } else if (summary.pendingCount > 0) {
    label = `${summary.pendingCount} pendente${summary.pendingCount > 1 ? 's' : ''}`;
    bg = COLORS.warningSoft;
    fg = '#B45309';
    icon = <RefreshCw size={13} color={fg} />;
  }

  return (
    <Pressable
      onPress={isSyncing ? undefined : onPress}
      disabled={isSyncing}
      style={({ pressed }) => [
        styles.badge,
        { backgroundColor: bg },
        pressed && onPress && !isSyncing ? styles.pressed : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Status de sincronização: ${label}`}
    >
      {icon}
      <Text style={[styles.label, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: 190,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.75,
  },
});
