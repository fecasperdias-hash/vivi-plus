import { useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { errorMessage, get, post } from '@/api/client';
import type { Package } from '@/api/types';
import { Body, Button, Card, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';
import { useOnForeground } from '@/lib/useForeground';
import { PLAY_BILLING, usePlayBilling } from '@/billing/play';
import { formatBRL } from '@/lib/date';

const LABEL: Record<string, string> = { vip_week: '1 semana', vip_month: '1 mês', vip_quarter: '3 meses' };
const PERKS = ['Selo VIP no perfil', 'Prioridade na descoberta', 'Ver quem visitou seu perfil', 'Bônus diário maior'];

export default function Vip() {
  const t = useTheme();
  const me = useAuth((s) => s.me);
  const play = usePlayBilling();
  const [busy, setBusy] = useState<string | null>(null);
  const pk = useQuery({ queryKey: ['packages'], queryFn: () => get<{ items: Package[] }>('/v1/shop/packages') });
  useOnForeground(() => { void useAuth.getState().refreshMe(); });
  const active = (me?.vipUntil ?? 0) > Date.now();

  const buy = async (p: Package) => {
    if (PLAY_BILLING) { await play.buy(p.id); return; }
    setBusy(p.id);
    try {
      const c = await post<{ purchaseId: string; provider: string; checkoutUrl?: string }>('/v1/shop/checkout', { packageId: p.id });
      if (c.provider === 'mock') { await post('/v1/shop/mock/confirm', { purchaseId: c.purchaseId }); await useAuth.getState().refreshMe(); }
      else if (c.checkoutUrl) await Linking.openURL(c.checkoutUrl);
    } catch (e) { Alert.alert('VIP', errorMessage(e)); }
    finally { setBusy(null); }
  };

  return (
    <Screen>
      <BackHeader title="VIP" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <Card>
          <Text style={{ fontSize: 40 }}>👑</Text>
          <Text style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>{active ? `VIP até ${new Date(me!.vipUntil).toLocaleDateString('pt-BR')}` : 'Seja VIP'}</Text>
          <View style={{ gap: 4, marginTop: space.sm }}>{PERKS.map((p) => <Body key={p}>✓ {p}</Body>)}</View>
        </Card>
        {(pk.data?.items ?? []).filter((p) => p.type === 'vip').map((p) => (
          <Card key={p.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View><Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>{LABEL[p.id] ?? p.id}</Text><Body sub>{formatBRL(Math.round(p.amountCents / (p.vipDays / 7)))}/semana</Body></View>
              <Button label={play.prices[p.id] ?? formatBRL(p.amountCents)} onPress={() => buy(p)} loading={busy === p.id || (PLAY_BILLING && play.busy)} disabled={!!busy || (PLAY_BILLING && (!play.ready || play.busy))} />
            </Row>
          </Card>
        ))}
        <Body sub style={{ textAlign: 'center' }}>Pagamento único por período, sem renovação automática.</Body>
      </ScrollView>
    </Screen>
  );
}
