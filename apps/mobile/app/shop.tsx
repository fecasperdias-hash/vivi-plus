import { useState } from 'react';
import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage, get, post } from '@/api/client';
import type { Package, Wallet } from '@/api/types';
import { Body, Button, Card, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';
import { useOnForeground } from '@/lib/useForeground';
import { PLAY_BILLING, usePlayBilling } from '@/billing/play';
import { formatBRL } from '@/lib/date';

/** Loja de moedas. Preço e bônus vêm do servidor; o saldo só muda depois da confirmação do pagamento. */
export default function Shop() {
  const t = useTheme();
  const qc = useQueryClient();
  const play = usePlayBilling();
  const [busy, setBusy] = useState<string | null>(null);
  const pk = useQuery({ queryKey: ['packages'], queryFn: () => get<{ items: Package[] }>('/v1/shop/packages') });
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: () => get<Wallet>('/v1/wallet') });

  const buy = async (p: Package) => {
    if (PLAY_BILLING) { await play.buy(p.id); return; }
    setBusy(p.id);
    try {
      const c = await post<{ purchaseId: string; provider: string; checkoutUrl?: string }>('/v1/shop/checkout', { packageId: p.id });
      if (c.provider === 'mock') {
        await post('/v1/shop/mock/confirm', { purchaseId: c.purchaseId });
        await refresh();
        Alert.alert('Pronto', 'Compra de teste confirmada.');
      } else if (c.checkoutUrl) {
        await Linking.openURL(c.checkoutUrl);
        Alert.alert('Pagamento', 'Conclua o pagamento no navegador. Suas moedas aparecem aqui assim que for confirmado.');
      }
    } catch (e) { Alert.alert('Loja', errorMessage(e)); }
    finally { setBusy(null); }
  };

  const refresh = async () => {
    await useAuth.getState().refreshMe();
    await qc.invalidateQueries({ queryKey: ['wallet'] });
  };

  useOnForeground(() => { void refresh(); });

  const coins = (pk.data?.items ?? []).filter((p) => p.type === 'coins');

  return (
    <Screen>
      <BackHeader title="Loja de moedas" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <Card><Body sub>Seu saldo</Body><Text style={{ color: t.text, fontSize: 30, fontWeight: '800' }}>🪙 {wallet.data?.coins ?? 0}</Text></Card>
        {coins.map((p) => (
          <Card key={p.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Text style={{ color: t.text, fontSize: 20, fontWeight: '800' }}>🪙 {p.coins + p.bonus}</Text>
                {p.bonus > 0 && <Body sub>{p.coins} + {p.bonus} de bônus</Body>}
              </View>
              <Button label={play.prices[p.id] ?? formatBRL(p.amountCents)} onPress={() => buy(p)} loading={busy === p.id || (PLAY_BILLING && play.busy)} disabled={!!busy || (PLAY_BILLING && (!play.ready || play.busy))} />
            </Row>
          </Card>
        ))}
        <Body sub style={{ textAlign: 'center' }}>Moedas são usadas para chamadas com criadores e presentes. Compras não são reembolsáveis, exceto quando exigido por lei.</Body>
      </ScrollView>
    </Screen>
  );
}
