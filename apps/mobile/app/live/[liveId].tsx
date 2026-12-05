import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { errorMessage, post } from '@/api/client';
import type { Live, PublicUser, RtcGrant, ServerEvent } from '@/api/types';
import { Body, Row, Screen } from '@/ui/components';
import { GiftSheet, ReportSheet } from '@/ui/sheets';
import { useServerEvents, useSocket } from '@/realtime/RealtimeProvider';
import { RemoteVideo, RtcRoom } from '@/rtc/RtcRoom';
import '@/rtc/setup';

interface ChatLine { id: string; from: string; body: string; gift?: string }

/** Espectador de live: vídeo do host, chat em tempo real, presentes animados e denúncia. */
export default function LiveViewer() {
  const { liveId } = useLocalSearchParams<{ liveId: string }>();
  const socket = useSocket();
  const [live, setLive] = useState<Live | null>(null);
  const [grant, setGrant] = useState<RtcGrant | null>(null);
  const [viewers, setViewers] = useState(0);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [text, setText] = useState('');
  const [gift, setGift] = useState(false);
  const [report, setReport] = useState(false);
  const [burst, setBurst] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    post<{ live: Live; rtc: RtcGrant }>(`/v1/lives/${liveId}/join`)
      .then((r) => { if (!alive) return; setLive(r.live); setViewers(r.live.viewers); setGrant(r.rtc); })
      .catch((e) => { Alert.alert('Live', errorMessage(e)); router.back(); });
    return () => { alive = false; void post(`/v1/lives/${liveId}/leave`).catch(() => undefined); };
  }, [liveId]);

  const push = (l: ChatLine) => setLines((cur) => [l, ...cur].slice(0, 60));

  useServerEvents(useCallback((ev: ServerEvent) => {
    if (!('liveId' in ev) && ev.type !== 'live.gift') return;
    if (ev.type === 'live.viewers' && ev.liveId === liveId) setViewers(ev.viewers);
    if (ev.type === 'live.chat' && ev.liveId === liveId) push({ id: `${ev.at}-${ev.from.id}`, from: ev.from.nickname, body: ev.body });
    if (ev.type === 'live.gift' && ev.contextId === liveId) {
      push({ id: ev.sendId, from: ev.from.nickname, body: `enviou ${ev.gift.icon} ${ev.gift.name}`, gift: ev.gift.icon });
      setBurst(ev.gift.icon);
      setTimeout(() => setBurst(null), 1800);
    }
    if (ev.type === 'live.ended' && ev.liveId === liveId) { Alert.alert('Live', 'A transmissão terminou.'); router.back(); }
  }, [liveId]));

  const send = () => {
    const body = text.trim();
    if (!body) return;
    socket.send({ type: 'live.chat', liveId, body });
    setText('');
  };

  const host: PublicUser | null = live?.host ?? null;

  return (
    <Screen edges={[]} style={{ backgroundColor: '#000' }}>
      {grant ? (
        <RtcRoom grant={grant} publish={false} onDisconnected={() => undefined}>
          <RemoteVideo placeholder={<Body style={{ color: '#aaa' }}>Carregando transmissão…</Body>} />
        </RtcRoom>
      ) : null}
      <View style={{ position: 'absolute', top: 56, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
        <View style={{ backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>{host?.nickname ?? ''} · 👁 {viewers}</Text>
        </View>
        <Pressable onPress={() => router.back()} accessibilityLabel="Sair da live"><Ionicons name="close-circle" size={34} color="#fff" /></Pressable>
      </View>
      {burst && <Text style={{ position: 'absolute', top: '35%', alignSelf: 'center', fontSize: 120 }}>{burst}</Text>}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, gap: 8 }}>
        <FlatList inverted data={lines} keyExtractor={(l) => l.id} style={{ maxHeight: 180 }}
          renderItem={({ item }) => (
            <Text style={{ color: '#fff', marginVertical: 2, textShadowColor: '#000', textShadowRadius: 4 }}>
              <Text style={{ fontWeight: '800', color: item.gift ? '#FFB84D' : '#C7B8FF' }}>{item.from} </Text>{item.body}
            </Text>
          )} />
        <Row>
          <TextInput value={text} onChangeText={setText} onSubmitEditing={send} returnKeyType="send" placeholder="Diga algo…" placeholderTextColor="#ccc" maxLength={300} accessibilityLabel="Mensagem da live"
            style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', color: '#fff', paddingHorizontal: 16 }} />
          <Pressable onPress={() => setGift(true)} accessibilityLabel="Enviar presente" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#FF5C8A', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="gift" size={22} color="#fff" /></Pressable>
          <Pressable onPress={() => setReport(true)} accessibilityLabel="Denunciar" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="flag" size={20} color="#fff" /></Pressable>
        </Row>
      </View>
      {host && <GiftSheet visible={gift} onClose={() => setGift(false)} recipientId={host.id} context="live" contextId={liveId} />}
      {host && <ReportSheet visible={report} onClose={() => setReport(false)} userId={host.id} context={`live:${liveId}`} />}
    </Screen>
  );
}
