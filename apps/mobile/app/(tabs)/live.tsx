import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { Live } from '@/api/types';
import { Button, Empty, Row, Screen, Title } from '@/ui/components';
import { radius, space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';

export default function LiveList() {
  const t = useTheme();
  const isCreator = useAuth((s) => s.me?.isCreator ?? false);
  const q = useInfiniteQuery({
    queryKey: ['lives'], initialPageParam: 0, refetchInterval: 20_000,
    queryFn: ({ pageParam }) => get<{ items: Live[]; nextCursor: number | null }>(`/v1/lives?cursor=${pageParam}`),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen>
      <View style={{ padding: space.lg, gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title>Ao vivo</Title>
          {isCreator && <Button label="Transmitir" kind="accent" onPress={() => router.push('/live/go')} />}
        </Row>
      </View>
      <FlatList
        data={items} numColumns={2} keyExtractor={(l) => l.id}
        columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.lg }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor={t.primary} />}
        onEndReached={() => q.hasNextPage && q.fetchNextPage()}
        ListEmptyComponent={q.isLoading ? undefined : <Empty text="Nenhuma live no momento." />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/live/[liveId]', params: { liveId: item.id } })} accessibilityRole="button"
            accessibilityLabel={`Live ${item.title} de ${item.host?.nickname ?? ''}`}
            style={{ flex: 1, aspectRatio: 0.78, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.chip }}>
            {item.host?.avatarUrl && <Image source={{ uri: item.host.avatarUrl }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" />}
            <View style={{ position: 'absolute', top: space.sm, left: space.sm, right: space.sm, flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: '#fff', backgroundColor: t.accent, paddingHorizontal: 8, borderRadius: 6, fontWeight: '800', overflow: 'hidden' }}>AO VIVO</Text>
              <Text style={{ color: '#fff', backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 8, borderRadius: 6, overflow: 'hidden' }}>👁 {item.viewers}</Text>
            </View>
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.md, backgroundColor: 'rgba(0,0,0,0.4)' }}>
              <Text numberOfLines={1} style={{ color: '#fff', fontWeight: '800' }}>{item.title}</Text>
              <Text numberOfLines={1} style={{ color: '#fff', opacity: 0.85, fontSize: 12 }}>{item.host?.nickname} · {item.host?.country}</Text>
            </View>
          </Pressable>
        )}
      />
    </Screen>
  );
}
