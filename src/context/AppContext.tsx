import NetInfo from '@react-native-community/netinfo';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import {
  deleteMedicationPreset,
  ensurePresetsExist,
  getMeta,
  getPetProfile,
  listMedicationPresets,
  savePetProfile,
  upsertMedicationPreset,
} from '@/db/presetsRepository';
import {
  bulkImportReadings,
  countPendingReadings,
  countSyncedReadings,
  createReading,
  listReadings,
  softDeleteReading,
  updateReading,
} from '@/db/readingsRepository';
import { getFirebaseAuth, getFirebaseDb, isFirebaseConfigured } from '@/services/firebase';
import { FirestoreCloudStore, SqliteLocalStore } from '@/services/syncAdapters';
import { SyncEngine } from '@/services/syncEngine';
import {
  DEFAULT_PET_PROFILE,
  DiscoveredPreset,
  MedicationPreset,
  PetProfile,
  Reading,
  ReadingInput,
  SyncProgress,
  SyncSummary,
} from '@/types/models';

interface AppContextValue {
  isReady: boolean;
  readings: Reading[];
  presets: MedicationPreset[];
  petProfile: PetProfile;
  user: User | null;
  isOnline: boolean;
  firebaseConfigured: boolean;
  syncSummary: SyncSummary;
  refreshLocalData: () => Promise<void>;
  addReading: (input: ReadingInput) => Promise<Reading>;
  editReading: (id: string, input: ReadingInput) => Promise<Reading>;
  removeReading: (id: string) => Promise<void>;
  importReadingsBatch: (
    inputs: ReadingInput[],
    discoveredPresets: DiscoveredPreset[]
  ) => Promise<number>;
  savePreset: (input: {
    id?: string;
    name: string;
    defaultDose: string;
    active?: boolean;
  }) => Promise<void>;
  removePreset: (id: string) => Promise<void>;
  updatePetProfile: (profile: PetProfile) => Promise<void>;
  syncNow: () => Promise<void>;
  clearCloudAndResync: () => Promise<{
    success: boolean;
    backupId: string | null;
    backedUpReadings: number;
    error: string | null;
  }>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const LAST_SYNC_META_KEY = 'last_sync_at';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [presets, setPresets] = useState<MedicationPreset[]>([]);
  const [petProfile, setPetProfile] = useState<PetProfile>(DEFAULT_PET_PROFILE);
  const [user, setUser] = useState<User | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncedCount, setSyncedCount] = useState(0);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<SyncSummary['state']>(
    isFirebaseConfigured ? 'unauthenticated' : 'unconfigured'
  );
  const [lastError, setLastError] = useState<string | null>(null);

  const userRef = useRef<User | null>(null);
  const isOnlineRef = useRef<boolean>(true);
  const syncingRef = useRef<boolean>(false);
  const syncEngineRef = useRef<SyncEngine | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  const getEngine = useCallback((): SyncEngine | null => {
    if (!isFirebaseConfigured) return null;
    if (syncEngineRef.current) return syncEngineRef.current;
    const db = getFirebaseDb();
    if (!db) return null;
    syncEngineRef.current = new SyncEngine(new SqliteLocalStore(), new FirestoreCloudStore(db));
    return syncEngineRef.current;
  }, []);

  const refreshLocalData = useCallback(async () => {
    const [loadedReadings, loadedPresets, loadedProfile, pending, synced, rawLastSync] =
      await Promise.all([
        listReadings(),
        listMedicationPresets(true),
        getPetProfile(),
        countPendingReadings(),
        countSyncedReadings(),
        getMeta(LAST_SYNC_META_KEY),
      ]);
    setReadings(loadedReadings);
    setPresets(loadedPresets);
    setPetProfile(loadedProfile);
    setPendingCount(pending);
    setSyncedCount(synced);
    if (rawLastSync) {
      const parsed = Number.parseInt(rawLastSync, 10);
      if (Number.isFinite(parsed) && parsed > 0) setLastSyncAt(parsed);
      else if (parsed === 0) setLastSyncAt(null);
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (syncingRef.current) return;

    if (!isFirebaseConfigured) {
      setSyncState('unconfigured');
      return;
    }

    const activeUser = userRef.current;
    if (!activeUser) {
      setSyncState('unauthenticated');
      return;
    }

    if (!isOnlineRef.current) {
      setSyncState('offline');
      return;
    }

    const engine = getEngine();
    if (!engine) {
      setSyncState('unconfigured');
      return;
    }

    if (engine.running) return;

    syncingRef.current = true;
    setSyncState('syncing');
    setLastError(null);
    setSyncProgress({
      phase: 'preparing',
      totalToSend: 0,
      sentCount: 0,
      remainingCount: 0,
      message: 'Preparando sincronização...',
    });

    try {
      const result = await engine.sync(activeUser.uid, (progress) => {
        setSyncProgress(progress);
        if (progress.phase === 'pushing_readings' && progress.totalToSend > 0) {
          setPendingCount(progress.remainingCount);
          void countSyncedReadings().then((c) => setSyncedCount(c));
        }
      });
      await refreshLocalData();

      if (result.success) {
        setLastSyncAt(result.lastSyncAt);
        setSyncState('idle');
        setLastError(null);
      } else {
        setSyncState(isOnlineRef.current ? 'error' : 'offline');
        setLastError(result.error);
      }
    } finally {
      syncingRef.current = false;
      setSyncProgress(null);
    }
  }, [getEngine, refreshLocalData]);

  const clearCloudAndResync = useCallback(async (): Promise<{
    success: boolean;
    backupId: string | null;
    backedUpReadings: number;
    error: string | null;
  }> => {
    if (syncingRef.current) {
      return {
        success: false,
        backupId: null,
        backedUpReadings: 0,
        error: 'Aguarde a sincronização atual terminar.',
      };
    }
    if (!isFirebaseConfigured) {
      return {
        success: false,
        backupId: null,
        backedUpReadings: 0,
        error: 'Firebase não configurado.',
      };
    }
    const activeUser = userRef.current;
    if (!activeUser) {
      return {
        success: false,
        backupId: null,
        backedUpReadings: 0,
        error: 'Entre na sua conta antes de limpar a nuvem.',
      };
    }
    if (!isOnlineRef.current) {
      return {
        success: false,
        backupId: null,
        backedUpReadings: 0,
        error: 'Sem conexão com a internet.',
      };
    }
    const engine = getEngine();
    if (!engine) {
      return {
        success: false,
        backupId: null,
        backedUpReadings: 0,
        error: 'Firebase indisponível.',
      };
    }

    syncingRef.current = true;
    setSyncState('syncing');
    setLastError(null);
    setSyncProgress({
      phase: 'backing_up',
      totalToSend: 0,
      sentCount: 0,
      remainingCount: 0,
      message: 'Criando backup compactado na nuvem antes de limpar...',
    });

    let clearSuccess = false;
    let clearError: string | null = null;
    let backupId: string | null = null;
    let backedUpReadings = 0;

    try {
      const clearResult = await engine.clearCloudAndResetLocal(activeUser.uid, (progress) => {
        setSyncProgress(progress);
      });
      await refreshLocalData();
      if (!clearResult.success) {
        setSyncState('error');
        setLastError(clearResult.error);
        clearError = clearResult.error;
      } else {
        clearSuccess = true;
        backupId = clearResult.backupId;
        backedUpReadings = clearResult.backedUpReadings;
      }
    } finally {
      syncingRef.current = false;
      setSyncProgress(null);
    }

    if (clearSuccess) {
      await syncNow();
      return { success: true, backupId, backedUpReadings, error: null };
    }
    return { success: false, backupId: null, backedUpReadings: 0, error: clearError };
  }, [getEngine, refreshLocalData, syncNow]);

  // Initial SQLite load
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await refreshLocalData();
      } catch (err) {
        console.error('Erro ao inicializar banco local:', err);
      } finally {
        if (mounted) setIsReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshLocalData]);

  // Firebase Auth listener
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setSyncState('unconfigured');
      return;
    }
    const auth = getFirebaseAuth();
    if (!auth) {
      setSyncState('unconfigured');
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      userRef.current = nextUser;
      if (nextUser) {
        setSyncState(isOnlineRef.current ? 'idle' : 'offline');
        void syncNow();
      } else {
        setSyncState('unauthenticated');
      }
    });

    return unsubscribe;
  }, [syncNow]);

  // Network connectivity listener
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      const wasOffline = !isOnlineRef.current;
      isOnlineRef.current = online;
      setIsOnline(online);

      if (!online && isFirebaseConfigured && userRef.current) {
        setSyncState('offline');
      } else if (online && wasOffline && isFirebaseConfigured && userRef.current) {
        void syncNow();
      }
    });
    return unsubscribe;
  }, [syncNow]);

  // Sync when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && isFirebaseConfigured && userRef.current && isOnlineRef.current) {
        void syncNow();
      }
    });
    return () => sub.remove();
  }, [syncNow]);

  const addReading = useCallback(
    async (input: ReadingInput): Promise<Reading> => {
      const saved = await createReading(input);
      await refreshLocalData();
      void syncNow();
      return saved;
    },
    [refreshLocalData, syncNow]
  );

  const editReading = useCallback(
    async (id: string, input: ReadingInput): Promise<Reading> => {
      const saved = await updateReading(id, input);
      await refreshLocalData();
      void syncNow();
      return saved;
    },
    [refreshLocalData, syncNow]
  );

  const removeReading = useCallback(
    async (id: string): Promise<void> => {
      await softDeleteReading(id);
      await refreshLocalData();
      void syncNow();
    },
    [refreshLocalData, syncNow]
  );

  const importReadingsBatch = useCallback(
    async (
      inputs: ReadingInput[],
      discoveredPresets: DiscoveredPreset[]
    ): Promise<number> => {
      const count = await bulkImportReadings(inputs);
      if (discoveredPresets.length > 0) {
        await ensurePresetsExist(discoveredPresets);
      }
      await refreshLocalData();
      void syncNow();
      return count;
    },
    [refreshLocalData, syncNow]
  );

  const savePreset = useCallback(
    async (input: { id?: string; name: string; defaultDose: string; active?: boolean }) => {
      await upsertMedicationPreset(input);
      await refreshLocalData();
      void syncNow();
    },
    [refreshLocalData, syncNow]
  );

  const removePreset = useCallback(
    async (id: string) => {
      await deleteMedicationPreset(id);
      await refreshLocalData();
      void syncNow();
    },
    [refreshLocalData, syncNow]
  );

  const updatePetProfile = useCallback(async (profile: PetProfile) => {
    await savePetProfile(profile);
    setPetProfile(profile);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error('Firebase ainda não configurado.');
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error('Firebase ainda não configurado.');
    await createUserWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signOut = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await firebaseSignOut(auth);
  }, []);

  const syncSummary: SyncSummary = useMemo(
    () => ({
      state: !isFirebaseConfigured
        ? 'unconfigured'
        : !user
        ? 'unauthenticated'
        : !isOnline
        ? 'offline'
        : syncState,
      pendingCount,
      syncedCount,
      lastSyncAt,
      lastError,
      progress: syncProgress,
    }),
    [isOnline, lastError, lastSyncAt, pendingCount, syncedCount, syncProgress, syncState, user]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      isReady,
      readings,
      presets,
      petProfile,
      user,
      isOnline,
      firebaseConfigured: isFirebaseConfigured,
      syncSummary,
      refreshLocalData,
      addReading,
      editReading,
      removeReading,
      importReadingsBatch,
      savePreset,
      removePreset,
      updatePetProfile,
      syncNow,
      clearCloudAndResync,
      signIn,
      signUp,
      signOut,
    }),
    [
      isReady,
      readings,
      presets,
      petProfile,
      user,
      isOnline,
      syncSummary,
      refreshLocalData,
      addReading,
      editReading,
      removeReading,
      importReadingsBatch,
      savePreset,
      removePreset,
      updatePetProfile,
      syncNow,
      clearCloudAndResync,
      signIn,
      signUp,
      signOut,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp deve ser usado dentro de AppProvider.');
  }
  return ctx;
}
