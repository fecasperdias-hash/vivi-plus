import { Alert, FlatList, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage, get, post } from '@/api/client';
import type { LedgerItem, Wallet } from '@/api/types';
import { Body, Button, Card, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';
import { timeAgo } from '@/lib/date';

const KIND: Record<string, string> = { call_earning: 'Chamada', gift_received: 'Presente recebido', payout: 'Repasse' };
const MIN_PAYOUT = 1000;

export default function Earnings() {
  const t = useTheme();
  const qc = useQueryClient();
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: () => get<Wallet>('/v1/wallet') });
  const ledger = useQuery({ queryKey: ['ledger'], queryFn: () => get<{ items: LedgerItem[] }>('/v1/wallet/ledger') });
  const earnings = wallet.data?.earnings ?? 0;

  const payout = useMutation({
    mutationFn: () => post('/v1/payouts', { amount: earnings }),
    onSuccess: async () => { await qc.invalidateQueries(); await useAuth.getState().refreshMe(); Alert.alert('Repasse', 'Solicitação enviada. Você receberá pelo método cadastrado após a análise.'); },
    onError: (e) => Alert.alert('Repasse', errorMessage(e)),
  });

  return (
    <Screen>
      <BackHeader title="Meus ganhos" />
      <View style={{ padding: space.lg, gap: space.lg, flex: 1 }}>
        <Card>
          <Body sub>Disponível para repasse</Body>
          <Text style={{ color: t.text, fontSize: 32, fontWeight: '800' }}>🪙 {earnings}</Text>
          <Button label={earnings >= MIN_PAYOUT ? 'Solicitar repasse' : `Mínimo de ${MIN_PAYOUT}`} onPress={() => payout.mutate()} disabled={earnings < MIN_PAYOUT} loading={payout.isPending} />
        </Card>
        <FlatList data={(ledger.data?.items ?? []).filter((i) => i.currency === 'earnings')} keyExtractor={(i) => i.id}
          renderItem={({ item }) => (
            <Row style={{ justifyContent: 'space-between', paddingVertical: space.sm }}>
              <View><Text style={{ color: t.text }}>{KIND[item.kind] ?? item.kind}</Text><Body sub>{timeAgo(item.created_at)}</Body></View>
              <Text style={{ color: item.amount >= 0 ? t.success : t.danger, fontWeight: '800' }}>{item.amount >= 0 ? '+' : ''}{item.amount}</Text>
            </Row>
          )} />
      </View>
    </Screen>
  );
}
