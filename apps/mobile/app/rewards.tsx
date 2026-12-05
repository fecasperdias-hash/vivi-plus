import { Alert, ScrollView, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage, get, post } from '@/api/client';
import type { Rewards } from '@/api/types';
import { Body, Button, Card, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { radius, space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';

export default function RewardsScreen() {
  const t = useTheme();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['rewards'], queryFn: () => get<Rewards>('/v1/rewards') });
  const done = async () => { await qc.invalidateQueries({ queryKey: ['rewards'] }); await useAuth.getState().refreshMe(); };

  const checkin = useMutation({
    mutationFn: () => post<{ reward: number }>('/v1/rewards/checkin'),
    onSuccess: async (r) => { await done(); Alert.alert('Check-in', `+${r.reward} moedas`); },
    onError: (e) => Alert.alert('Check-in', errorMessage(e)),
  });
  const claim = useMutation({
    mutationFn: (id: string) => post(`/v1/rewards/missions/${id}/claim`),
    onSuccess: done, onError: (e) => Alert.alert('Missão', errorMessage(e)),
  });

  const c = data?.checkin;
  return (
    <Screen>
      <BackHeader title="Bônus e missões" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <Card>
          <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>Check-in diário</Text>
          <Body sub>Sequência atual: {c?.streak ?? 0} dia(s)</Body>
          <Row style={{ marginVertical: space.md, gap: 6 }}>
            {(c?.rewards ?? []).map((r, i) => {
              const got = i < (c?.streak ?? 0);
              return (
                <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.sm, backgroundColor: got ? t.primary : t.chip }}>
                  <Text style={{ color: got ? t.primaryText : t.sub, fontSize: 11 }}>Dia {i + 1}</Text>
                  <Text style={{ color: got ? t.primaryText : t.text, fontWeight: '800' }}>{r}</Text>
                </View>
              );
            })}
          </Row>
          <Button label={c?.claimedToday ? 'Já resgatado hoje' : 'Resgatar'} onPress={() => checkin.mutate()} disabled={!c || c.claimedToday} loading={checkin.isPending} />
        </Card>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>Missões de hoje</Text>
        {(data?.missions ?? []).map((m) => {
          const ready = m.progress >= m.target && !m.claimed;
          return (
            <Card key={m.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: '700' }}>{m.title}</Text>
                  <Body sub>{m.progress}/{m.target} · {m.rewardCoins ? `+${m.rewardCoins} moedas` : `🎟️ passe de ${m.rewardPassSeconds}s`}</Body>
                </View>
                <Button label={m.claimed ? 'Resgatado' : 'Resgatar'} onPress={() => claim.mutate(m.id)} disabled={!ready} />
              </Row>
            </Card>
          );
        })}
      </ScrollView>
    </Screen>
  );
}
