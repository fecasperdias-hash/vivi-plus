import { FlatList, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { del, get } from '@/api/client';
import type { PublicUser } from '@/api/types';
import { Avatar, Button, Empty, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';

export default function Blocked() {
  const t = useTheme();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['blocks'], queryFn: () => get<{ items: PublicUser[] }>('/v1/blocks') });
  const unblock = useMutation({ mutationFn: (id: string) => del(`/v1/blocks/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['blocks'] }) });
  return (
    <Screen>
      <BackHeader title="Usuários bloqueados" />
      <FlatList data={data?.items ?? []} keyExtractor={(u) => u.id}
        ListEmptyComponent={isLoading ? undefined : <Empty text="Você não bloqueou ninguém." />}
        renderItem={({ item }) => (
          <Row style={{ padding: space.lg }}>
            <Avatar uri={item.avatarUrl} name={item.nickname} size={44} />
            <View style={{ flex: 1 }}><Text style={{ color: t.text, fontWeight: '700' }}>{item.nickname}</Text></View>
            <Button label="Desbloquear" kind="ghost" onPress={() => unblock.mutate(item.id)} />
          </Row>
        )} />
    </Screen>
  );
}
