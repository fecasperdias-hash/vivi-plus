import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { errorMessage, post } from '@/api/client';
import type { RtcGrant, ServerEvent } from '@/api/types';
import { Body, Button, Field, Screen, Title } from '@/ui/components';
import { space } from '@/ui/theme';
import { useServerEvents } from '@/realtime/RealtimeProvider';
import { LocalPip, MediaControls, RtcRoom } from '@/rtc/RtcRoom';
import '@/rtc/setup';

/** Host: dá título e transmite. Presentes recebidos aparecem na hora; ganhos vão para a carteira de criador. */
export default function GoLive() {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<{ id: string; rtc: RtcGrant } | null>(null);
  const [earned, setEarned] = useState(0);
  const [lastGift, setLastGift] = useState<string | null>(null);

  useServerEvents(useCallback((ev: ServerEvent) => {
    if (ev.type === 'live.gift' || ev.type === 'gift.received') {
      setEarned((n) => n + ev.gift.price);
      setLastGift(`${ev.from.nickname} enviou ${ev.gift.icon}`);
      setTimeout(() => setLastGift(null), 2500);
    }
  }, []));

  const start = async () => {
    setBusy(true);
    try { setSession(await post<{ id: string; rtc: RtcGrant }>('/v1/lives', { title: title.trim() })); }
    catch (e) { Alert.alert('Live', errorMessage(e)); }
    finally { setBusy(false); }
  };

  const end = async () => {
    if (session) await post(`/v1/lives/${session.id}/end`).catch(() => undefined);
    router.back();
  };

  if (!session) {
    return (
      <Screen edges={['top', 'bottom']}>
        <View style={{ padding: space.xl, gap: space.lg }}>
          <Title>Nova live</Title>
          <Field label="Título" value={title} onChangeText={setTitle} maxLength={60} placeholder="Ex.: Bate-papo da noite" />
          <Body sub>Você precisa liberar câmera e microfone. Conteúdo explícito é proibido e transmissões são moderadas.</Body>
          <Button label="Iniciar transmissão" onPress={start} loading={busy} disabled={title.trim().length < 2} />
          <Button label="Cancelar" kind="ghost" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={[]} style={{ backgroundColor: '#000' }}>
      <RtcRoom grant={session.rtc} publish onError={(e) => Alert.alert('Conexão', e.message)}>
        <LocalPip />
        <View style={{ position: 'absolute', bottom: 48, left: 0, right: 0, alignItems: 'center', gap: 16 }}>
          <MediaControls />
        </View>
      </RtcRoom>
      <View style={{ position: 'absolute', top: 56, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
        <View style={{ backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>🔴 AO VIVO · 🪙 {earned} em presentes</Text>
        </View>
        <Pressable onPress={end} accessibilityLabel="Encerrar live"><Ionicons name="stop-circle" size={38} color="#E5484D" /></Pressable>
      </View>
      {lastGift && <Text style={{ position: 'absolute', top: '40%', alignSelf: 'center', color: '#fff', fontSize: 26, fontWeight: '800' }}>{lastGift}</Text>}
    </Screen>
  );
}
