import { useCallback } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { ChatPreview, ServerEvent } from '@/api/types';
import { Avatar, Body, Empty, Row, Screen, StatusDot, Title } from '@/ui/components';
import { space, useTheme } from '@/ui/theme';
import { useServerEvents } from '@/realtime/RealtimeProvider';
import { timeAgo } from '@/lib/date';

export default function Messages() {
  const t = useTheme();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['chats'], queryFn: () => get<{ items: ChatPreview[] }>('/v1/chats') });

  useServerEvents(useCallback((ev: ServerEvent) => {
    if (ev.type === 'message.new' || ev.type === 'message.sent' || ev.type === 'message.read') void qc.invalidateQueries({ queryKey: ['chats'] });
  }, [qc]));

  return (
    <Screen>
      <View style={{ padding: space.lg }}><Title>Mensagens</Title></View>
      <FlatList
        data={data?.items ?? []} keyExtractor={(c) => c.user.id}
        ListEmptyComponent={isLoading ? undefined : <Empty text="Nenhuma conversa ainda. Visite um perfil e diga oi!" />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/chat/[userId]', params: { userId: item.user.id } })} accessibilityRole="button"
            style={{ paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <Row>
              <Avatar uri={item.user.avatarUrl} name={item.user.nickname} size={52} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ gap: 6 }}><StatusDot status={item.user.status} /><Text style={{ color: t.text, fontWeight: '700', flex: 1 }} numberOfLines={1}>{item.user.nickname}</Text><Body sub>{timeAgo(item.lastMessage.at)}</Body></Row>
                <Body sub numberOfLines={1}>{item.lastMessage.body}</Body>
              </View>
              {item.unread > 0 && <Text style={{ backgroundColor: t.accent, color: '#fff', minWidth: 22, textAlign: 'center', borderRadius: 11, overflow: 'hidden', fontWeight: '800', paddingHorizontal: 6 }}>{item.unread}</Text>}
            </Row>
          </Pressable>
        )}
      />
    </Screen>
  );
}
