import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { ChatPreview } from '@/api/types';
import { useTheme } from '@/ui/theme';

export default function TabsLayout() {
  const t = useTheme();
  const { data } = useQuery({ queryKey: ['chats'], queryFn: () => get<{ items: ChatPreview[] }>('/v1/chats'), refetchInterval: 30_000 });
  const unread = data?.items.reduce((n, c) => n + c.unread, 0) ?? 0;
  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: t.primary, tabBarInactiveTintColor: t.sub, tabBarStyle: { backgroundColor: t.card, borderTopColor: t.line } }}>
      <Tabs.Screen name="index" options={{ title: 'Descobrir', tabBarIcon: icon('compass') }} />
      <Tabs.Screen name="match" options={{ title: 'Match', tabBarIcon: icon('videocam') }} />
      <Tabs.Screen name="live" options={{ title: 'Ao vivo', tabBarIcon: icon('radio') }} />
      <Tabs.Screen name="messages" options={{ title: 'Mensagens', tabBarIcon: icon('chatbubbles'), tabBarBadge: unread > 0 ? unread : undefined }} />
      <Tabs.Screen name="me" options={{ title: 'Eu', tabBarIcon: icon('person-circle') }} />
    </Tabs>
  );
}
