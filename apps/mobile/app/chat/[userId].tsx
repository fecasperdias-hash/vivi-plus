import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from '@/api/client';
import type { Message, Profile, ServerEvent } from '@/api/types';
import { Avatar, Body, Row, Screen } from '@/ui/components';
import { GiftSheet, ReportSheet } from '@/ui/sheets';
import { radius, space, useTheme } from '@/ui/theme';
import { useServerEvents, useSocket } from '@/realtime/RealtimeProvider';
import { useAuth } from '@/store/auth';

export default function Chat() {
  const t = useTheme();
  const qc = useQueryClient();
  const socket = useSocket();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const meId = useAuth((s) => s.me!.id);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const [gift, setGift] = useState(false);
  const [report, setReport] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);

  const peer = useQuery({ queryKey: ['profile', userId], queryFn: () => get<Profile>(`/v1/users/${userId}`) });

  useEffect(() => {
    get<{ items: Message[] }>(`/v1/chats/${userId}/messages`).then((r) => setMsgs(r.items));
    void post(`/v1/chats/${userId}/read`).then(() => qc.invalidateQueries({ queryKey: ['chats'] }));
  }, [userId, qc]);

  useServerEvents(useCallback((ev: ServerEvent) => {
    if (ev.type === 'message.new' && ev.message.from === userId) {
      setMsgs((m) => (m.some((x) => x.id === ev.message.id) ? m : [...m, ev.message]));
      void post(`/v1/chats/${userId}/read`);
    }
    if (ev.type === 'message.sent' && ev.message.to === userId) setMsgs((m) => (m.some((x) => x.id === ev.message.id) ? m : [...m, ev.message]));
    if (ev.type === 'typing' && ev.from === userId) {
      setTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 2500);
    }
  }, [userId]));

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    try { await post(`/v1/chats/${userId}/messages`, { body }); }
    catch { setText(body); }
  };

  const onChange = (v: string) => {
    setText(v);
    if (Date.now() - lastTypingSent.current > 2000) { lastTypingSent.current = Date.now(); socket.send({ type: 'typing', to: userId }); }
  };

  const p = peer.data;
  const data = [...msgs].reverse();

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Row style={{ padding: space.md, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Voltar" hitSlop={10}><Ionicons name="chevron-back" size={26} color={t.text} /></Pressable>
          <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/profile/[userId]', params: { userId } })}>
            <Row><Avatar uri={p?.avatarUrl} name={p?.nickname ?? '?'} size={38} /><View><Text style={{ color: t.text, fontWeight: '700' }}>{p?.nickname ?? '…'}</Text><Body sub>{typing ? 'digitando…' : p?.status ?? ''}</Body></View></Row>
          </Pressable>
          <Pressable onPress={() => setGift(true)} accessibilityLabel="Enviar presente" hitSlop={10}><Ionicons name="gift" size={24} color={t.accent} /></Pressable>
          <Pressable onPress={() => setReport(true)} accessibilityLabel="Denunciar" hitSlop={10}><Ionicons name="flag-outline" size={22} color={t.sub} /></Pressable>
        </Row>
        <FlatList inverted data={data} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: space.lg, gap: space.sm }}
          renderItem={({ item }) => {
            const mine = item.from === meId;
            return (
              <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '80%', backgroundColor: mine ? t.primary : t.card, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.sm, borderWidth: mine ? 0 : 1, borderColor: t.line }}>
                <Text style={{ color: mine ? t.primaryText : t.text, fontSize: 16 }}>{item.body}</Text>
              </View>
            );
          }} />
        <Row style={{ padding: space.md, borderTopWidth: 1, borderTopColor: t.line }}>
          <TextInput value={text} onChangeText={onChange} placeholder="Mensagem" placeholderTextColor={t.sub} multiline maxLength={2000} accessibilityLabel="Mensagem"
            style={{ flex: 1, maxHeight: 110, minHeight: 44, backgroundColor: t.card, color: t.text, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingTop: 12, borderWidth: 1, borderColor: t.line }} />
          <Pressable onPress={send} accessibilityLabel="Enviar" disabled={!text.trim()} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.4 }}>
            <Ionicons name="send" size={20} color={t.primaryText} />
          </Pressable>
        </Row>
      </KeyboardAvoidingView>
      <GiftSheet visible={gift} onClose={() => setGift(false)} recipientId={userId} context="chat" />
      <ReportSheet visible={report} onClose={() => setReport(false)} userId={userId} context="chat" />
    </Screen>
  );
}
