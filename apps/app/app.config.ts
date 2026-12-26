import type { ExpoConfig } from 'expo/config';

// Roboczy identyfikator – potwierdź przed rejestracją w sklepach (po publikacji nie można go zmienić).
const APP_ID = 'com.gboost.eqaio';
const MICROPHONE = 'EQ-AIO nagrywa głos tylko po naciśnięciu „Nagraj”, aby przygotować szybki wpis.';

const config: ExpoConfig = {
  name: 'EQ-AIO',
  slug: 'eq-aio',
  version: '0.1.0',
  scheme: 'eqaio',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: { bundleIdentifier: APP_ID, supportsTablet: true },
  android: {
    package: APP_ID,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#2F5D46' },
  },
  // Identyfikator projektu EAS (po `eas init`) – bez niego push pozostaje wyłączony.
  ...(process.env.EAS_PROJECT_ID ? { extra: { eas: { projectId: process.env.EAS_PROJECT_ID } } } : {}),
  web: { bundler: 'metro', output: 'single', favicon: './assets/favicon.png' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-font',
    'expo-notifications',
    ['expo-splash-screen', { image: './assets/adaptive-icon.png', imageWidth: 200, backgroundColor: '#2F5D46', dark: { backgroundColor: '#101511' } }],
    '@maplibre/maplibre-react-native',
    [
      'expo-audio',
      { microphonePermission: MICROPHONE, enableBackgroundRecording: false, enableBackgroundPlayback: false },
    ],
    [
      'expo-location',
      {
        // Tylko pozycja przy otwartej aplikacji: bez uprawnienia „zawsze” i bez pracy w tle.
        locationWhenInUsePermission: 'EQ-AIO zapisuje trasę jazdy z GPS, gdy rozpoczniesz nagrywanie i aplikacja jest otwarta.',
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        isIosBackgroundLocationEnabled: false,
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: 'EQ-AIO używa aparatu do zdjęć koni i dokumentów.',
        photosPermission: 'EQ-AIO potrzebuje dostępu do wybranych zdjęć, aby je załączyć.',
        microphonePermission: MICROPHONE,
      },
    ],
  ],
};

export default config;
