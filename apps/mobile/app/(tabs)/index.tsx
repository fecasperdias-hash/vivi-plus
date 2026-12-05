import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { PublicUser } from '@/api/types';
import { Chip, CoinBadge, Empty, Row, Screen, StatusDot, Title } from '@/ui/components';
import { radius, space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';

type Filter = 'all' | 'online' | 'creators';

export default function Discover() {
  const t = useTheme();
  const coins = useAuth((s) => s.me?.coins ?? 0);
  const [filter, setFilter] = useState<Filter>('all');

  const q = useInfiniteQuery({
    queryKey: ['discover', filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => get<{ items: PublicUser[]; nextCursor: number | null }>(
      `/v1/discover?cursor=${pageParam}&limit=20${filter === 'online' ? '&onlineOnly=true' : ''}${filter === 'creators' ? '&creatorsOnly=true' : ''}`),
    getNextPageParam: (p) => (p.items.length ? p.nextCursor : undefined),
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen>
      <View style={{ padding: space.lg, gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title>Descobrir</Title>
          <CoinBadge coins={coins} onPress={() => router.push('/shop')} />
        </Row>
        <Row>
          <Chip label="Todos" active={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip label="Online" active={filter === 'online'} onPress={() => setFilter('online')} />
          <Chip label="Criadores" active={filter === 'creators'} onPress={() => setFilter('creators')} />
        </Row>
      </View>
      <FlatList
        data={items}
        numColumns={2}
        keyExtractor={(u) => u.id}
        columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.lg }}
        contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => { void q.refetch(); }} tintColor={t.primary} />}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={q.isLoading ? undefined : <Empty text="Ninguém por aqui ainda. Puxe para atualizar." />}
        renderItem={({ item }) => <ProfileCard u={item} />}
      />
    </Screen>
  );
}

function ProfileCard({ u }: { u: PublicUser }) {
  const t = useTheme();
  return (
    <Pressable onPress={() => router.push({ pathname: '/profile/[userId]', params: { userId: u.id } })} accessibilityRole="button" accessibilityLabel={`Perfil de ${u.nickname}`}
      style={{ flex: 1, aspectRatio: 0.78, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.chip }}>
      {u.avatarUrl ? <Image source={{ uri: u.avatarUrl }} style={{ ...absolute }} contentFit="cover" /> : <View style={{ ...absolute, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 56 }}>🙂</Text></View>}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.md, backgroundColor: 'rgba(0,0,0,0.38)' }}>
        <Row style={{ gap: 6 }}>
          <StatusDot status={u.status} />
          <Text numberOfLines={1} style={{ color: '#fff', fontWeight: '800', flex: 1 }}>{u.nickname}</Text>
          {u.isVip && <Text>👑</Text>}
        </Row>
        <Text style={{ color: '#fff', opacity: 0.85, fontSize: 12 }}>{u.country}{u.isCreator ? ` · 🪙 ${u.callPrice}/min` : ''}</Text>
      </View>
    </Pressable>
  );
}

const absolute = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;
