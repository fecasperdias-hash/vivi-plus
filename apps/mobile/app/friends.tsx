import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { PublicUser } from '@/api/types';
import { Avatar, Body, Chip, Empty, Row, Screen, StatusDot } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';

const TABS = [['friends', 'Amigos'], ['fans', 'Fãs'], ['following', 'Seguindo']] as const;

export default function Friends() {
  const t = useTheme();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('friends');
  const { data, isLoading } = useQuery({ queryKey: ['rel', tab], queryFn: () => get<{ items: PublicUser[] }>(`/v1/${tab}`) });
  return (
    <Screen>
      <BackHeader title="Contatos" />
      <Row style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>{TABS.map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => setTab(k)} />)}</Row>
      <FlatList data={data?.items ?? []} keyExtractor={(u) => u.id}
        ListEmptyComponent={isLoading ? undefined : <Empty text="Ninguém aqui ainda." />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/profile/[userId]', params: { userId: item.id } })} style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
            <Row><Avatar uri={item.avatarUrl} name={item.nickname} size={48} /><View style={{ flex: 1 }}><Text style={{ color: t.text, fontWeight: '700' }}>{item.nickname}</Text><Body sub>{item.country}</Body></View><StatusDot status={item.status} /></Row>
          </Pressable>
        )} />
    </Screen>
  );
}
