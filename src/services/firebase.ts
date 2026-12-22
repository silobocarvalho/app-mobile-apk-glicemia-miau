import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  initializeAuth,
  type Persistence,
} from 'firebase/auth';
import { Firestore, getFirestore, initializeFirestore } from 'firebase/firestore';
import { Platform } from 'react-native';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function resolveReactNativePersistence(): Persistence | undefined {
  if (Platform.OS === 'web') return undefined;
  try {
    // Firebase v13 ships getReactNativePersistence under @firebase/auth's RN entry
    // resolved by Metro on native platforms.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const authModule = require('firebase/auth') as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
    };
    if (typeof authModule.getReactNativePersistence === 'function') {
      return authModule.getReactNativePersistence(AsyncStorage);
    }
  } catch {
    // Fallback to default Auth persistence if unavailable.
  }
  return undefined;
}

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) return null;
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (cachedAuth) return cachedAuth;

  try {
    const persistence = resolveReactNativePersistence();
    cachedAuth = persistence
      ? initializeAuth(app, { persistence })
      : getAuth(app);
  } catch {
    // If auth was already initialized (e.g. Fast Refresh), reuse the existing instance.
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (cachedDb) return cachedDb;

  if (Platform.OS === 'web') {
    cachedDb = getFirestore(app);
    return cachedDb;
  }

  try {
    // WebChannel streaming can stall silently in React Native / Expo Go.
    // Force HTTP long polling for reliable batch writes and queries on Android/iOS.
    cachedDb = initializeFirestore(app, {
      experimentalForceLongPolling: true,
    });
  } catch {
    // Already initialized (e.g. Fast Refresh)
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}
