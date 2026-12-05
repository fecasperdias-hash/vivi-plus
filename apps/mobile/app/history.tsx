import { FlatList, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { CallHistoryItem } from '@/api/types';
import { Avatar, Body, Empty, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';
import { formatDuration, timeAgo } from '@/lib/date';

const STATE: Record<string, string> = { ended: 'Concluída', missed: 'Perdida', declined: 'Recusada', cancelled: 'Cancelada', ringing: 'Tocando', active: 'Em andamento' };

export default function History() {
  const t = useTheme();
  const { data, isLoading } = useQuery({ queryKey: ['history'], queryFn: () => get<{ items: CallHistoryItem[] }>('/v1/calls') });
  return (
    <Screen>
      <BackHeader title="Histórico de chamadas" />
      <FlatList data={data?.items ?? []} keyExtractor={(c) => c.id}
        ListEmptyComponent={isLoading ? undefined : <Empty text="Nenhuma chamada ainda." />}
        renderItem={({ item }) => {
          const dur = item.answeredAt && item.endedAt ? Math.round((item.endedAt - item.answeredAt) / 1000) : 0;
          return (
            <Pressable disabled={!item.user} onPress={() => item.user && router.push({ pathname: '/profile/[userId]', params: { userId: item.user.id } })}
              style={{ paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: t.line }}>
              <Row>
                <Avatar uri={item.user?.avatarUrl} name={item.user?.nickname ?? '?'} size={48} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: '700' }}>{item.user?.nickname ?? 'Usuário'}</Text>
                  <Body sub>{item.direction === 'out' ? '↗ Feita' : '↙ Recebida'} · {STATE[item.state] ?? item.state}{dur ? ` · ${formatDuration(dur)}` : ''}</Body>
                </View>
                <Body sub>{timeAgo(item.createdAt)}</Body>
              </Row>
            </Pressable>
          );
        }} />
    </Screen>
  );
}
