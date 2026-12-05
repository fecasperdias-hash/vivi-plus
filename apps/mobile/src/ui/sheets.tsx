import { useState } from 'react';
import { Alert, Modal, Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { get, post, errorMessage } from '@/api/client';
import type { Gift } from '@/api/types';
import { useAuth } from '@/store/auth';
import { Body, Button, Chip, Row } from './components';
import { radius, space, useTheme } from './theme';
import { router } from 'expo-router';

function Sheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: React.ReactNode; title: string }) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: t.overlay }} onPress={onClose} accessibilityLabel="Fechar" />
      <View style={{ backgroundColor: t.card, padding: space.xl, gap: space.lg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }}>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: '800' }}>{title}</Text>
        {children}
      </View>
    </Modal>
  );
}

export function GiftSheet({ visible, onClose, recipientId, context, contextId }: {
  visible: boolean; onClose: () => void; recipientId: string; context: 'live' | 'call' | 'chat'; contextId?: string;
}) {
  const t = useTheme();
  const coins = useAuth((s) => s.me?.coins ?? 0);
  const [busy, setBusy] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['gifts'], queryFn: () => get<{ items: Gift[] }>('/v1/gifts'), staleTime: 3600_000 });

  const send = async (g: Gift) => {
    setBusy(g.id);
    try {
      const r = await post<{ balance: number }>('/v1/gifts/send', { giftId: g.id, recipientId, context, contextId, idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2)}` });
      useAuth.getState().setCoins(r.balance);
      onClose();
    } catch (e) {
      const msg = errorMessage(e);
      if (msg.includes('moedas')) Alert.alert('Saldo insuficiente', msg, [{ text: 'Cancelar' }, { text: 'Recarregar', onPress: () => { onClose(); router.push('/shop'); } }]);
      else Alert.alert('Presente', msg);
    } finally { setBusy(null); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Enviar presente">
      <Body sub>Seu saldo: 🪙 {coins}</Body>
      <Row style={{ flexWrap: 'wrap', gap: space.md }}>
        {(data?.items ?? []).map((g) => (
          <Pressable key={g.id} disabled={!!busy} onPress={() => send(g)} accessibilityRole="button" accessibilityLabel={`${g.name}, ${g.price} moedas`}
            style={{ width: '30%', alignItems: 'center', padding: space.md, borderRadius: radius.md, backgroundColor: t.chip, opacity: busy && busy !== g.id ? 0.5 : 1 }}>
            <Text style={{ fontSize: 34 }}>{g.icon}</Text>
            <Text style={{ color: t.text, fontWeight: '700' }}>{g.name}</Text>
            <Text style={{ color: t.sub, fontSize: 12 }}>🪙 {g.price}</Text>
          </Pressable>
        ))}
      </Row>
    </Sheet>
  );
}

const REASONS: [string, string][] = [
  ['harassment', 'Assédio'], ['nudity', 'Nudez não permitida'], ['minor', 'Parece menor de idade'], ['scam', 'Golpe / pede dinheiro'],
  ['spam', 'Spam'], ['impersonation', 'Perfil falso'], ['violence', 'Violência'], ['other', 'Outro'],
];

export function ReportSheet({ visible, onClose, userId, context }: { visible: boolean; onClose: () => void; userId: string; context?: string }) {
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (alsoBlock: boolean) => {
    if (!reason) return;
    setBusy(true);
    try {
      await post('/v1/reports', { userId, reason, context: context ?? '' });
      if (alsoBlock) await post(`/v1/blocks/${userId}`);
      Alert.alert('Obrigado', 'Recebemos sua denúncia e vamos analisar.');
      onClose();
    } catch (e) { Alert.alert('Denúncia', errorMessage(e)); }
    finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Denunciar">
      <Row style={{ flexWrap: 'wrap' }}>{REASONS.map(([v, l]) => <Chip key={v} label={l} active={reason === v} onPress={() => setReason(v)} />)}</Row>
      <Button label="Denunciar e bloquear" kind="danger" onPress={() => submit(true)} disabled={!reason} loading={busy} />
      <Button label="Só denunciar" kind="ghost" onPress={() => submit(false)} disabled={!reason || busy} />
    </Sheet>
  );
}
