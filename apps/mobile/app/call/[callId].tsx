import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { get, post, errorMessage } from '@/api/client';
import type { Call, RtcGrant, ServerEvent } from '@/api/types';
import { Body, Screen } from '@/ui/components';
import { GiftSheet, ReportSheet } from '@/ui/sheets';
import { useServerEvents } from '@/realtime/RealtimeProvider';
import { LocalPip, MediaControls, RemoteVideo, RtcRoom } from '@/rtc/RtcRoom';
import '@/rtc/setup';
import { formatDuration } from '@/lib/date';
import { useAuth } from '@/store/auth';

type Phase = 'ringing' | 'connecting' | 'active' | 'ended';

const END_TEXT: Record<string, string> = {
  timeout: 'Sem resposta.', declined: 'Chamada recusada.', cancelled: 'Chamada cancelada.',
  insufficient_coins: 'Suas moedas acabaram. Recarregue para continuar.', hangup: 'Chamada encerrada.',
};

/** Chamada 1:1: toca → (aceite) → conecta no LiveKit → cobrança por minuto informada pelo servidor. */
export default function CallScreen() {
  const { callId, peer, role } = useLocalSearchParams<{ callId: string; peer: string; role: 'caller' | 'callee' }>();
  const qc = useQueryClient();
  const [phase, setPhase] = useState<Phase>(role === 'callee' ? 'connecting' : 'ringing');
  const [grant, setGrant] = useState<RtcGrant | null>(null);
  const [price, setPrice] = useState(0);
  const [free, setFree] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [gift, setGift] = useState(false);
  const [report, setReport] = useState(false);
  const ended = useRef(false);

  const fetchGrant = useCallback(async () => {
    try {
      const r = await get<{ call: Call; rtc: RtcGrant }>(`/v1/calls/${callId}/rtc`);
      setPrice(r.call.pricePerMin); setFree(r.call.freeSeconds); setGrant(r.rtc); setPhase('active');
    } catch (e) { Alert.alert('Chamada', errorMessage(e)); finish('error'); }
  }, [callId]);

  const finish = useCallback((reason: string) => {
    if (ended.current) return;
    ended.current = true;
    setPhase('ended');
    void qc.invalidateQueries({ queryKey: ['wallet'] });
    void qc.invalidateQueries({ queryKey: ['history'] });
    const msg = END_TEXT[reason];
    if (msg && reason !== 'hangup') Alert.alert('Chamada', msg);
    router.back();
  }, [qc]);

  useEffect(() => { if (role === 'callee') void fetchGrant(); }, [role, fetchGrant]);

  useServerEvents(useCallback((ev: ServerEvent) => {
    if (!('callId' in ev) || ev.callId !== callId) return;
    if (ev.type === 'call.accepted') void fetchGrant();
    if (ev.type === 'call.ended') finish(ev.reason);
  }, [callId, fetchGrant, finish]));

  useEffect(() => {
    if (phase !== 'active') return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  const hangup = async () => {
    await post(`/v1/calls/${callId}/end`).catch(() => undefined);
    finish('hangup');
  };

  const freeLeft = Math.max(0, free - seconds);
  const isCaller = role === 'caller';

  return (
    <Screen edges={[]} style={{ backgroundColor: '#000' }}>
      {grant && phase === 'active' ? (
        <RtcRoom grant={grant} publish onDisconnected={() => void hangup()} onError={(e) => Alert.alert('Conexão', e.message)}>
          <RemoteVideo placeholder={<Body style={{ color: '#aaa' }}>Aguardando vídeo…</Body>} />
          <LocalPip />
          <View style={{ position: 'absolute', bottom: 48, left: 0, right: 0, alignItems: 'center', gap: 20 }}>
            <MediaControls />
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {peer && <RoundBtn icon="gift" label="Presente" onPress={() => setGift(true)} color="#FF5C8A" />}
              <RoundBtn icon="call" label="Encerrar" onPress={hangup} color="#E5484D" rotate />
              <RoundBtn icon="flag" label="Denunciar" onPress={() => setReport(true)} color="#555" />
            </View>
          </View>
        </RtcRoom>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24 }}>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>{phase === 'ringing' ? 'Chamando…' : 'Conectando…'}</Text>
          {isCaller && phase === 'ringing' && <RoundBtn icon="close" label="Cancelar" onPress={hangup} color="#E5484D" />}
        </View>
      )}

      {phase === 'active' && (
        <View style={{ position: 'absolute', top: 56, left: 16, gap: 4 }} pointerEvents="none">
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 18 }}>{formatDuration(seconds)}</Text>
          {isCaller && price > 0 && (
            <Text style={{ color: '#fff', backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' }}>
              {freeLeft > 0 ? `🎟️ ${freeLeft}s grátis` : `🪙 ${price}/min · saldo ${useAuth.getState().me?.coins ?? 0}`}
            </Text>
          )}
        </View>
      )}

      {peer && <GiftSheet visible={gift} onClose={() => setGift(false)} recipientId={peer} context="call" contextId={callId} />}
      {peer && <ReportSheet visible={report} onClose={() => setReport(false)} userId={peer} context={`call:${callId}`} />}
    </Screen>
  );
}

function RoundBtn({ icon, label, onPress, color, rotate }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; color: string; rotate?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={28} color="#fff" style={rotate ? { transform: [{ rotate: '135deg' }] } : undefined} />
    </Pressable>
  );
}
