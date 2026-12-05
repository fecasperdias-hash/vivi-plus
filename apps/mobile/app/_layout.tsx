import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuth } from '@/store/auth';
import { RealtimeProvider } from '@/realtime/RealtimeProvider';
import { useTheme } from '@/ui/theme';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } });

function Gate() {
  const t = useTheme();
  const ready = useAuth((s) => s.ready);
  const me = useAuth((s) => s.me);
  const segments = useSegments();

  useEffect(() => { void useAuth.getState().bootstrap(); }, []);

  useEffect(() => {
    if (!ready) return;
    const inAuth = segments[0] === '(auth)';
    if (!me && !inAuth) router.replace('/(auth)/welcome');
    else if (me && inAuth) router.replace('/(tabs)');
  }, [ready, me, segments]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.primary} /></View>;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
      <Stack.Screen name="incoming/[callId]" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
      <Stack.Screen name="call/[callId]" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
      <Stack.Screen name="live/[liveId]" options={{ presentation: 'fullScreenModal' }} />
      <Stack.Screen name="live/go" options={{ presentation: 'fullScreenModal' }} />
    </Stack>
  );
}

export default function Root() {
  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeProvider>
        <StatusBar style="auto" />
        <Gate />
      </RealtimeProvider>
    </QueryClientProvider>
  );
}
