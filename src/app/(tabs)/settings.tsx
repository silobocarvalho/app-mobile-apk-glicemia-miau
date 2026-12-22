import {
  Cat,
  Cloud,
  LogOut,
  Pill,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useApp } from '@/context/AppContext';
import { COLORS } from '@/theme/colors';
import { formatDateTimePtBr } from '@/utils/dateTime';

export default function SettingsScreen() {
  const {
    petProfile,
    presets,
    user,
    firebaseConfigured,
    syncSummary,
    syncNow,
    clearCloudAndResync,
    signIn,
    signUp,
    signOut,
    savePreset,
    removePreset,
    updatePetProfile,
  } = useApp();

  // Auth form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Preset form
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetDose, setNewPresetDose] = useState('');

  // Pet profile form
  const [petName, setPetName] = useState(petProfile.name);
  const [lowMax, setLowMax] = useState(String(petProfile.thresholds.lowMax));
  const [targetMax, setTargetMax] = useState(String(petProfile.thresholds.targetMax));
  const [elevatedMax, setElevatedMax] = useState(String(petProfile.thresholds.elevatedMax));

  useEffect(() => {
    setPetName(petProfile.name);
    setLowMax(String(petProfile.thresholds.lowMax));
    setTargetMax(String(petProfile.thresholds.targetMax));
    setElevatedMax(String(petProfile.thresholds.elevatedMax));
  }, [petProfile]);

  const activePresets = presets.filter((p) => !p.deletedAt);
  const isSyncing = syncSummary.state === 'syncing';
  const progress = syncSummary.progress;
  const progressPercent =
    progress && progress.totalToSend > 0
      ? Math.min(100, Math.round((progress.sentCount / progress.totalToSend) * 100))
      : 0;

  const handleClearCloudAndResync = () => {
    if (isSyncing) return;
    Alert.alert(
      'Fazer backup, limpar nuvem e reenviar?',
      'Antes de apagar qualquer dado da nuvem, o app salva automaticamente um backup compactado (JSON) em users/.../backups no Firestore. Se o backup falhar, nada será apagado. Os registros do seu celular também não são apagados.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Backup e reenviar',
          style: 'destructive',
          onPress: () => {
            void clearCloudAndResync().then((res) => {
              if (!res.success && res.error) {
                Alert.alert('Erro', res.error);
              } else if (res.success && res.backupId) {
                Alert.alert(
                  'Backup salvo e sincronizado',
                  `Backup compactado criado na nuvem:\n${res.backupId}\n(${res.backedUpReadings} medições salvas)`
                );
              }
            });
          },
        },
      ]
    );
  };

  const handleAuth = async (mode: 'signin' | 'signup') => {
    if (!email.trim() || password.length < 6) {
      Alert.alert('Dados incompletos', 'Informe um e-mail válido e senha com pelo menos 6 caracteres.');
      return;
    }
    setAuthLoading(true);
    try {
      if (mode === 'signin') await signIn(email, password);
      else await signUp(email, password);
      setPassword('');
    } catch (err) {
      Alert.alert(
        'Erro na autenticação',
        err instanceof Error ? err.message : 'Verifique seu e-mail e senha.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAddPreset = async () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) {
      Alert.alert('Nome obrigatório', 'Digite o nome da medicação.');
      return;
    }
    await savePreset({ name: trimmed, defaultDose: newPresetDose.trim(), active: true });
    setNewPresetName('');
    setNewPresetDose('');
  };

  const handleDeletePreset = (id: string, name: string) => {
    Alert.alert('Remover atalho', `Remover "${name}" da lista de medicações rápidas?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: () => void removePreset(id) },
    ]);
  };

  const handleSaveProfile = async () => {
    const l = Number.parseInt(lowMax, 10);
    const t = Number.parseInt(targetMax, 10);
    const e = Number.parseInt(elevatedMax, 10);
    if (!petName.trim()) {
      Alert.alert('Nome inválido', 'Informe o nome do pet.');
      return;
    }
    if (!Number.isFinite(l) || !Number.isFinite(t) || !Number.isFinite(e) || !(l < t && t < e)) {
      Alert.alert(
        'Faixas inválidas',
        'Os limites devem estar em ordem crescente (Hipoglicemia < Controlada < Atenção).'
      );
      return;
    }
    await updatePetProfile({
      name: petName.trim(),
      thresholds: { lowMax: l, targetMax: t, elevatedMax: e },
    });
    Alert.alert('Salvo', 'Perfil e faixas de glicemia atualizados!');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.pageTitle}>Ajustes</Text>

        {/* Cloud / Firebase */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Cloud size={18} color={COLORS.primaryDark} />
            <Text style={styles.cardTitle}>Nuvem (Firebase Firestore)</Text>
          </View>

          {!firebaseConfigured ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoTitle}>Modo Offline Ativo</Text>
              <Text style={styles.infoText}>
                Seus dados já estão sendo salvos com segurança no banco SQLite do celular.
                Para ativar o backup em nuvem, preencha o arquivo `.env` com as chaves do seu
                projeto Firebase seguindo o guia no `README.md`.
              </Text>
            </View>
          ) : user ? (
            <View style={styles.signedInBox}>
              <Text style={styles.metaText}>
                Conta conectada: <Text style={styles.bold}>{user.email}</Text>
              </Text>

              <View style={styles.syncCountersRow}>
                <View style={styles.syncCounterCard}>
                  <Text style={styles.syncCounterLabel}>Enviados na nuvem</Text>
                  <Text style={[styles.syncCounterValue, { color: '#15803D' }]}>
                    {syncSummary.syncedCount}
                  </Text>
                </View>
                <View style={styles.syncCounterCard}>
                  <Text style={styles.syncCounterLabel}>Pendentes de envio</Text>
                  <Text
                    style={[
                      styles.syncCounterValue,
                      { color: syncSummary.pendingCount > 0 ? '#B45309' : COLORS.text },
                    ]}
                  >
                    {syncSummary.pendingCount}
                  </Text>
                </View>
              </View>

              <Text style={styles.metaText}>
                Última sincronização:{' '}
                <Text style={styles.bold}>
                  {syncSummary.lastSyncAt
                    ? formatDateTimePtBr(syncSummary.lastSyncAt)
                    : 'Ainda não realizada'}
                </Text>
              </Text>

              {isSyncing && progress ? (
                <View style={styles.progressBox}>
                  <View style={styles.progressHeader}>
                    <ActivityIndicator size="small" color={COLORS.primaryDark} />
                    <Text style={styles.progressText}>{progress.message}</Text>
                  </View>
                  {progress.totalToSend > 0 ? (
                    <View style={styles.progressTrack}>
                      <View
                        style={[styles.progressFill, { width: `${progressPercent}%` }]}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}

              {syncSummary.lastError ? (
                <Text style={[styles.metaText, { color: COLORS.danger }]}>
                  Último erro: {syncSummary.lastError}
                </Text>
              ) : null}

              <View style={styles.btnRow}>
                <Pressable
                  onPress={() => void syncNow()}
                  disabled={isSyncing}
                  style={[styles.primaryBtnFlex, isSyncing && styles.btnDisabled]}
                >
                  {isSyncing ? (
                    <ActivityIndicator size="small" color={COLORS.textInverse} />
                  ) : (
                    <RefreshCw size={16} color={COLORS.textInverse} />
                  )}
                  <Text style={styles.primaryBtnText}>
                    {isSyncing ? 'Sincronizando...' : 'Sincronizar agora'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void signOut()}
                  disabled={isSyncing}
                  style={[styles.outlineBtn, isSyncing && styles.btnDisabled]}
                >
                  <LogOut size={16} color={COLORS.textSecondary} />
                  <Text style={styles.outlineBtnText}>Sair</Text>
                </Pressable>
              </View>

              <Pressable
                onPress={handleClearCloudAndResync}
                disabled={isSyncing}
                style={[styles.resetCloudBtn, isSyncing && styles.btnDisabled]}
              >
                <Trash2 size={15} color={COLORS.danger} />
                <Text style={styles.resetCloudBtnText}>
                  Fazer backup, limpar nuvem e reenviar
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.authForm}>
              <Text style={styles.helperText}>
                Entre ou crie sua conta para sincronizar automaticamente todas as medições.
              </Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="Seu e-mail"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                style={styles.input}
              />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Senha (mín. 6 caracteres)"
                placeholderTextColor={COLORS.textMuted}
                secureTextEntry
                style={styles.input}
              />
              <View style={styles.btnRow}>
                <Pressable
                  onPress={() => void handleAuth('signin')}
                  disabled={authLoading}
                  style={styles.primaryBtnFlex}
                >
                  <Text style={styles.primaryBtnText}>Entrar</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleAuth('signup')}
                  disabled={authLoading}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>Criar conta</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        {/* Medication presets */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Pill size={18} color={COLORS.primaryDark} />
            <Text style={styles.cardTitle}>Medicações rápidas</Text>
          </View>
          <Text style={styles.helperText}>
            Atalhos exibidos ao cadastrar uma nova medição para adicionar em 1 toque.
          </Text>

          <View style={styles.presetList}>
            {activePresets.map((preset) => (
              <View key={preset.id} style={styles.presetRow}>
                <View style={styles.flex}>
                  <Text style={styles.presetName}>{preset.name}</Text>
                  <Text style={styles.presetDose}>
                    {preset.defaultDose ? `Dose padrão: ${preset.defaultDose}` : 'Sem dose padrão'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => handleDeletePreset(preset.id, preset.name)}
                  hitSlop={10}
                  style={styles.trashBtn}
                >
                  <Trash2 size={16} color={COLORS.danger} />
                </Pressable>
              </View>
            ))}
          </View>

          <View style={styles.addPresetRow}>
            <TextInput
              value={newPresetName}
              onChangeText={setNewPresetName}
              placeholder="Nome (ex.: Antibiótico)"
              placeholderTextColor={COLORS.textMuted}
              style={[styles.input, { flex: 1.3 }]}
            />
            <TextInput
              value={newPresetDose}
              onChangeText={setNewPresetDose}
              placeholder="Dose (opc.)"
              placeholderTextColor={COLORS.textMuted}
              style={[styles.input, { flex: 1 }]}
            />
          </View>
          <Pressable onPress={() => void handleAddPreset()} style={styles.secondaryBtn}>
            <Plus size={16} color={COLORS.primaryDark} />
            <Text style={styles.secondaryBtnText}>Adicionar atalho</Text>
          </Pressable>
        </View>

        {/* Pet profile & thresholds */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Cat size={18} color={COLORS.primaryDark} />
            <Text style={styles.cardTitle}>Perfil e faixas de referência</Text>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Nome do gato</Text>
            <TextInput
              value={petName}
              onChangeText={setPetName}
              style={styles.input}
              placeholder="Miau"
              placeholderTextColor={COLORS.textMuted}
            />
          </View>

          <View style={styles.thresholdsRow}>
            <View style={styles.thresholdCol}>
              <Text style={styles.fieldLabel}>Hipo (&le;)</Text>
              <TextInput
                value={lowMax}
                onChangeText={(t) => setLowMax(t.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.thresholdCol}>
              <Text style={styles.fieldLabel}>Controlada (até)</Text>
              <TextInput
                value={targetMax}
                onChangeText={(t) => setTargetMax(t.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.thresholdCol}>
              <Text style={styles.fieldLabel}>Atenção (até)</Text>
              <TextInput
                value={elevatedMax}
                onChangeText={(t) => setElevatedMax(t.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
          </View>
          <Text style={styles.helperText}>
            Valores acima de {elevatedMax || '250'} mg/dL são destacados como &quot;Alta&quot;.
            Confirme as faixas ideais com o veterinário do {petName || 'Miau'}.
          </Text>

          <Pressable onPress={() => void handleSaveProfile()} style={styles.primaryBtn}>
            <Save size={16} color={COLORS.textInverse} />
            <Text style={styles.primaryBtnText}>Salvar perfil e faixas</Text>
          </Pressable>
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
    paddingBottom: 36,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.text,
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
  infoBox: {
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  infoText: {
    fontSize: 12.5,
    color: COLORS.primaryDark,
    lineHeight: 18,
  },
  signedInBox: {
    gap: 8,
  },
  syncCountersRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: 2,
  },
  syncCounterCard: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  syncCounterLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  syncCounterValue: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 2,
  },
  progressBox: {
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: COLORS.primary,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  resetCloudBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.dangerSoft,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 2,
  },
  resetCloudBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.danger,
  },
  metaText: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  bold: {
    fontWeight: '700',
    color: COLORS.text,
  },
  authForm: {
    gap: 10,
  },
  helperText: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  input: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 12,
  },
  primaryBtnFlex: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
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
    gap: 6,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    paddingVertical: 11,
    borderRadius: 12,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  outlineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 12,
    borderRadius: 12,
  },
  outlineBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  presetList: {
    gap: 8,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  flex: { flex: 1 },
  presetName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
  },
  presetDose: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 1,
  },
  trashBtn: {
    padding: 6,
  },
  addPresetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  fieldGroup: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  thresholdsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  thresholdCol: {
    flex: 1,
    gap: 4,
  },
});
