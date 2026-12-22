import { router } from 'expo-router';
import { Cat, Plus, Search, Upload, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReadingCard } from '@/components/ReadingCard';
import { SyncBadge } from '@/components/SyncBadge';
import { useApp } from '@/context/AppContext';
import { COLORS, GLUCOSE_LEVEL_META } from '@/theme/colors';
import { classifyGlucose, Reading } from '@/types/models';
import { daysAgoIsoDate, formatDateHeadingPtBr } from '@/utils/dateTime';
import { searchReadings } from '@/utils/readingSearch';
import { computeGlucoseStats } from '@/utils/reportFormatter';

interface ReadingSection {
  title: string;
  date: string;
  data: Reading[];
}

export default function HistoryScreen() {
  const { readings, petProfile, syncSummary, syncNow, refreshLocalData } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const isSearching = searchQuery.trim().length > 0;

  const filteredReadings = useMemo(
    () => searchReadings(readings, searchQuery),
    [readings, searchQuery]
  );

  const sections = useMemo<ReadingSection[]>(() => {
    const groups = new Map<string, Reading[]>();
    for (const reading of filteredReadings) {
      const existing = groups.get(reading.date);
      if (existing) existing.push(reading);
      else groups.set(reading.date, [reading]);
    }
    return Array.from(groups.entries()).map(([date, data]) => ({
      title: formatDateHeadingPtBr(date),
      date,
      data,
    }));
  }, [filteredReadings]);

  const lastReading = readings[0] ?? null;

  const stats7d = useMemo(() => {
    const cutoff = daysAgoIsoDate(6);
    const recent = readings.filter((r) => r.date >= cutoff);
    return computeGlucoseStats(recent, petProfile.thresholds);
  }, [readings, petProfile.thresholds]);

  const stats30d = useMemo(() => {
    const cutoff = daysAgoIsoDate(29);
    const recent = readings.filter((r) => r.date >= cutoff);
    return computeGlucoseStats(recent, petProfile.thresholds);
  }, [readings, petProfile.thresholds]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await syncNow();
      await refreshLocalData();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSyncBadgePress = () => {
    if (syncSummary.state === 'unconfigured' || syncSummary.state === 'unauthenticated') {
      router.push('/(tabs)/settings');
    } else {
      void syncNow();
    }
  };

  const lastLevelMeta = lastReading
    ? GLUCOSE_LEVEL_META[classifyGlucose(lastReading.glucoseMgDl, petProfile.thresholds)]
    : null;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.avatar}>
            <Cat size={22} color={COLORS.primaryDark} />
          </View>
          <View>
            <Text style={styles.title}>{petProfile.name}</Text>
            <Text style={styles.subtitle}>Controle de glicemia</Text>
          </View>
        </View>
        <SyncBadge summary={syncSummary} onPress={handleSyncBadgePress} />
      </View>

      {readings.length > 0 ? (
        <View style={styles.searchWrap}>
          <Search size={17} color={COLORS.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Buscar valor, obs. ou remédio (ex.: 0.7 cetônicos)"
            placeholderTextColor={COLORS.textMuted}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInput}
          />
          {isSearching ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={10}
              style={styles.clearSearchBtn}
              accessibilityLabel="Limpar busca"
            >
              <X size={15} color={COLORS.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {isSearching ? (
        <View style={styles.searchSummaryRow}>
          <Text style={styles.searchSummaryText}>
            {filteredReadings.length === 0
              ? 'Nenhum resultado encontrado'
              : `${filteredReadings.length} mediç${
                  filteredReadings.length === 1 ? 'ão encontrada' : 'ões encontradas'
                }`}
          </Text>
          <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
            <Text style={styles.clearSearchLink}>Limpar busca</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.statsGrid}>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Última</Text>
              <Text
                style={[
                  styles.statValue,
                  lastLevelMeta ? { color: lastLevelMeta.text } : null,
                ]}
              >
                {lastReading ? `${lastReading.glucoseMgDl}` : '—'}
              </Text>
              <Text style={styles.statUnit}>
                {lastReading ? `${lastReading.time} · mg/dL` : 'sem dados'}
              </Text>
            </View>

            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Mín / Máx 7d</Text>
              <Text style={styles.statValueSm}>
                {stats7d.min !== null && stats7d.max !== null
                  ? `${stats7d.min} / ${stats7d.max}`
                  : '—'}
              </Text>
              <Text style={styles.statUnit}>mg/dL</Text>
            </View>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Média 7 dias</Text>
              <Text style={styles.statValue}>
                {stats7d.average !== null ? `${stats7d.average}` : '—'}
              </Text>
              <Text style={styles.statUnit}>
                {stats7d.count > 0
                  ? `${stats7d.count} mediç${stats7d.count > 1 ? 'ões' : 'ão'}`
                  : 'última semana'}
              </Text>
            </View>

            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Média 30 dias</Text>
              <Text style={styles.statValue}>
                {stats30d.average !== null ? `${stats30d.average}` : '—'}
              </Text>
              <Text style={styles.statUnit}>
                {stats30d.count > 0
                  ? `${stats30d.count} mediç${stats30d.count > 1 ? 'ões' : 'ão'}`
                  : 'último mês'}
              </Text>
            </View>
          </View>
        </View>
      )}

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.listContent,
          sections.length === 0 && styles.emptyListContent,
        ]}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionCount}>
              {section.data.length} registro{section.data.length > 1 ? 's' : ''}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <View style={styles.cardSpacing}>
            <ReadingCard
              reading={item}
              thresholds={petProfile.thresholds}
              expandNotes={isSearching}
              onPress={() => router.push(`/entry?id=${item.id}`)}
            />
          </View>
        )}
        ListEmptyComponent={
          isSearching ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconWrap}>
                <Search size={34} color={COLORS.primaryDark} />
              </View>
              <Text style={styles.emptyTitle}>
                Nada encontrado para &quot;{searchQuery.trim()}&quot;
              </Text>
              <Text style={styles.emptyDesc}>
                Tente buscar por outro termo, valor da glicemia, nome da medicação ou data.
              </Text>
              <Pressable
                onPress={() => setSearchQuery('')}
                style={styles.emptySecondaryBtn}
              >
                <X size={16} color={COLORS.primaryDark} />
                <Text style={styles.emptySecondaryText}>Limpar busca</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconWrap}>
                <Cat size={42} color={COLORS.primaryDark} />
              </View>
              <Text style={styles.emptyTitle}>Nenhuma medição registrada ainda</Text>
              <Text style={styles.emptyDesc}>
                Tudo que você anotar fica salvo na hora no celular, mesmo sem internet — sem
                risco de perder registros.
              </Text>
              <Pressable
                onPress={() => router.push('/entry')}
                style={styles.emptyPrimaryBtn}
              >
                <Plus size={18} color={COLORS.textInverse} />
                <Text style={styles.emptyPrimaryText}>Registrar primeira medição</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push('/(tabs)/reports')}
                style={styles.emptySecondaryBtn}
              >
                <Upload size={16} color={COLORS.primaryDark} />
                <Text style={styles.emptySecondaryText}>
                  Importar planilha do Google Sheets
                </Text>
              </Pressable>
            </View>
          )
        }
      />

      {readings.length > 0 ? (
        <Pressable
          onPress={() => router.push('/entry')}
          style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
          accessibilityRole="button"
          accessibilityLabel="Nova medição"
        >
          <Plus size={22} color={COLORS.textInverse} strokeWidth={2.5} />
          <Text style={styles.fabText}>Nova Medição</Text>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.text,
    lineHeight: 25,
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontWeight: '500',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: COLORS.text,
    padding: 0,
  },
  clearSearchBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    marginBottom: 4,
  },
  searchSummaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  clearSearchLink: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  statsGrid: {
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.text,
    marginTop: 2,
  },
  statValueSm: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.text,
    marginTop: 5,
    marginBottom: 2,
  },
  statUnit: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 100,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  sectionCount: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontWeight: '500',
  },
  cardSpacing: {
    marginBottom: 10,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 12,
  },
  emptyIconWrap: {
    width: 78,
    height: 78,
    borderRadius: 24,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.text,
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 8,
  },
  emptyPrimaryText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textInverse,
  },
  emptySecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
  },
  emptySecondaryText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primaryDark,
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 999,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  fabPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  fabText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textInverse,
  },
});
