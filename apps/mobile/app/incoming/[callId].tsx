import { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { post, errorMessage } from '@/api/client';
import type { ServerEvent } from '@/api/types';
import { Avatar, Body, Button, Screen } from '@/ui/components';
import { space, useTheme } from '@/ui/theme';
import { useServerEvents } from '@/realtime/RealtimeProvider';

/** Tela de chamada recebida. Fecha sozinha se quem ligou cancelar ou o tempo esgotar. */
export default function Incoming() {
  const t = useTheme();
  const { callId, name, avatar, price, from } = useLocalSearchParams<{ callId: string; name: string; avatar: string; price: string; from: string }>();
  const [busy, setBusy] = useState(false);

  useServerEvents(useCallback((ev: ServerEvent) => {
    if (ev.type === 'call.ended' && ev.callId === callId) router.back();
  }, [callId]));

  const accept = async () => {
    setBusy(true);
    try {
      await post(`/v1/calls/${callId}/accept`);
      router.replace({ pathname: '/call/[callId]', params: { callId, peer: from, role: 'callee' } });
    } catch (e) { Alert.alert('Chamada', errorMessage(e)); router.back(); }
  };
  const decline = async () => { setBusy(true); await post(`/v1/calls/${callId}/end`).catch(() => undefined); router.back(); };

  return (
    <Screen edges={['top', 'bottom']} style={{ backgroundColor: '#0b0a18' }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'space-between', padding: space.xl }}>
        <View style={{ alignItems: 'center', gap: space.md, marginTop: 80 }}>
          <Avatar uri={avatar || null} name={name ?? '?'} size={120} />
          <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>{name}</Text>
          <Body style={{ color: '#bbb' }}>Chamada de vídeo{Number(price) > 0 ? ` · você recebe por minuto` : ''}</Body>
        </View>
        <View style={{ width: '100%', gap: space.md }}>
          <Button label="Atender" onPress={accept} loading={busy} />
          <Button label="Recusar" kind="danger" onPress={decline} disabled={busy} />
        </View>
      </View>
      <View style={{ position: 'absolute', top: 0, left: 0, width: 0, height: 0, backgroundColor: t.bg }} />
    </Screen>
  );
}
