import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** URL da API. Defina EXPO_PUBLIC_API_URL; no emulador Android, localhost é 10.0.2.2. */
const fromEnv = process.env.EXPO_PUBLIC_API_URL;
const fromApp = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl;
let url = fromEnv ?? fromApp ?? 'http://localhost:4000';
if (Platform.OS === 'android') url = url.replace('localhost', '10.0.2.2');

export const API_URL = url.replace(/\/$/, '');
export const WS_URL = API_URL.replace(/^http/, 'ws') + '/v1/ws';
export const APP_NAME = 'VIVI+';
