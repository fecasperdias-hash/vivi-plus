import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { get, patch, post, errorMessage } from '@/api/client';
import type { PublicUser } from '@/api/types';
import { Avatar, Body, Button, CoinBadge, Row, Screen, Title } from '@/ui/components';
import { radius, space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';

/** Match: sorteia alguém online e livre para uma chamada de vídeo. Mostra quem está por perto (distância aproximada). */
export default function Match() {
  const t = useTheme();
  const coins = useAuth((s) => s.me?.coins ?? 0);
  const [busy, setBusy] = useState(false);
  const [located, setLocated] = useState(false);

  const nearby = useQuery({ queryKey: ['nearby', located], queryFn: () => get<{ items: PublicUser[]; total: number }>('/v1/nearby') });
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: () => get<{ videoPasses: number }>('/v1/wallet') });

  useEffect(() => {
    (async () => {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') return;
      await sendLocation();
    })().catch(() => undefined);
  }, []);

  async function sendLocation() {
    const pos = await Location.getLastKnownPositionAsync() ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
    if (!pos) return;
    // Arredonda para ~1 km: o servidor nunca recebe a posição exata.
    const r = (n: number) => Math.round(n * 100) / 100;
    await patch('/v1/me', { lat: r(pos.coords.latitude), lng: r(pos.coords.longitude) });
    setLocated(true);
  }

  const enableLocation = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') await sendLocation().catch(() => undefined);
  };

  const start = async () => {
    setBusy(true);
    try {
      const m = await post<{ callId: string; calleeId: string }>('/v1/match');
      router.push({ pathname: '/call/[callId]', params: { callId: m.callId, peer: m.calleeId, role: 'caller' } });
    } catch (e) {
      Alert.alert('Match', errorMessage(e));
    } finally { setBusy(false); }
  };

  const items = nearby.data?.items ?? [];

  return (
    <Screen>
      <View style={{ flex: 1, padding: space.lg, gap: space.lg }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title>Match</Title>
          <CoinBadge coins={coins} onPress={() => router.push('/shop')} />
        </Row>
        <View style={{ flex: 1, borderRadius: radius.lg, backgroundColor: t.card, borderWidth: 1, borderColor: t.line, padding: space.lg, gap: space.md }}>
          <Body sub>Pessoas online por perto</Body>
          {items.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }}>
              <Text style={{ fontSize: 48 }}>📍</Text>
              <Body sub style={{ textAlign: 'center' }}>Ative a localização aproximada para ver quem está por perto.</Body>
              <Button label="Ativar localização" kind="ghost" onPress={enableLocation} />
            </View>
          ) : (
            <Row style={{ flexWrap: 'wrap', gap: space.lg }}>
              {items.map((u) => (
                <View key={u.id} style={{ alignItems: 'center', gap: 4 }}>
                  <Avatar uri={u.avatarUrl} name={u.nickname} size={64} />
                  <Body sub>{u.distanceKm} km</Body>
                </View>
              ))}
            </Row>
          )}
        </View>
        <Button label="Iniciar vídeo match" onPress={start} loading={busy} />
        <Body sub style={{ textAlign: 'center' }}>
          {wallet.data?.videoPasses ? `🎟️ ${wallet.data.videoPasses} passe(s) de vídeo grátis` : 'Complete missões para ganhar passes de vídeo grátis'}
        </Body>
      </View>
    </Screen>
  );
}
