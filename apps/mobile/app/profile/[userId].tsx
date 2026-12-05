import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { del, errorMessage, get, post } from '@/api/client';
import type { Call, Profile, RtcGrant } from '@/api/types';
import { Body, Button, Chip, Row, Screen, StatusDot, Title } from '@/ui/components';
import { GiftSheet, ReportSheet } from '@/ui/sheets';
import { space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';

export default function ProfileScreen() {
  const t = useTheme();
  const qc = useQueryClient();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const meId = useAuth((s) => s.me!.id);
  const [gift, setGift] = useState(false);
  const [report, setReport] = useState(false);
  const [calling, setCalling] = useState(false);

  const q = useQuery({ queryKey: ['profile', userId], queryFn: () => get<Profile>(`/v1/users/${userId}`) });
  const follow = useMutation({
    mutationFn: (on: boolean) => (on ? post(`/v1/follows/${userId}`) : del(`/v1/follows/${userId}`)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', userId] }),
  });

  const call = async () => {
    setCalling(true);
    try {
      const r = await post<{ call: Call; rtc: RtcGrant }>('/v1/calls', { calleeId: userId });
      router.push({ pathname: '/call/[callId]', params: { callId: r.call.id, peer: userId, role: 'caller' } });
    } catch (e) { Alert.alert('Chamada', errorMessage(e)); }
    finally { setCalling(false); }
  };

  const block = () => Alert.alert('Bloquear', 'Vocês deixarão de se ver e de conversar.', [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Bloquear', style: 'destructive', onPress: async () => { await post(`/v1/blocks/${userId}`).catch(() => undefined); router.back(); } },
  ]);

  const p = q.data;
  if (!p) return <Screen><Body sub style={{ padding: space.xl }}>{q.isError ? 'Perfil indisponível.' : 'Carregando…'}</Body></Screen>;
  const mine = p.id === meId;
  const photos = p.photos.length ? p.photos.map((x) => x.url) : p.avatarUrl ? [p.avatarUrl] : [];

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <Pressable onPress={() => router.back()} accessibilityLabel="Voltar" style={{ padding: space.lg }}><Ionicons name="chevron-back" size={26} color={t.text} /></Pressable>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ height: 380 }}>
          {photos.length ? photos.map((u) => <Image key={u} source={{ uri: u }} style={{ width: 360, height: 380, marginHorizontal: space.lg, borderRadius: 22 }} contentFit="cover" />)
            : <View style={{ width: 360, height: 380, marginHorizontal: space.lg, borderRadius: 22, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 80 }}>🙂</Text></View>}
        </ScrollView>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Row><StatusDot status={p.status} /><Title>{p.nickname}</Title>{p.isVip && <Text style={{ fontSize: 22 }}>👑</Text>}</Row>
          <Body sub>{p.country} · {p.fans} fãs{p.isCreator ? ` · 🪙 ${p.callPrice}/min` : ' · chamadas gratuitas'}</Body>
          {!!p.bio && <Body>{p.bio}</Body>}
          <Row style={{ flexWrap: 'wrap' }}>{p.interests.map((i) => <Chip key={i} label={i} />)}</Row>
          {!mine && (
            <View style={{ gap: space.md, marginTop: space.md }}>
              <Button label={p.isCreator ? `Chamar de vídeo · 🪙 ${p.callPrice}/min` : 'Chamar de vídeo'} onPress={call} loading={calling} disabled={p.status !== 'online'} />
              <Row>
                <View style={{ flex: 1 }}><Button label="Mensagem" kind="ghost" onPress={() => router.push({ pathname: '/chat/[userId]', params: { userId } })} /></View>
                <View style={{ flex: 1 }}><Button label="Presente" kind="accent" onPress={() => setGift(true)} /></View>
              </Row>
              <Button label={p.following ? 'Seguindo' : 'Seguir'} kind="ghost" onPress={() => follow.mutate(!p.following)} />
              <Row style={{ justifyContent: 'center', gap: space.xl }}>
                <Pressable onPress={() => setReport(true)}><Text style={{ color: t.sub }}>Denunciar</Text></Pressable>
                <Pressable onPress={block}><Text style={{ color: t.danger }}>Bloquear</Text></Pressable>
              </Row>
            </View>
          )}
        </View>
      </ScrollView>
      <GiftSheet visible={gift} onClose={() => setGift(false)} recipientId={userId} context="chat" />
      <ReportSheet visible={report} onClose={() => setReport(false)} userId={userId} context="profile" />
    </Screen>
  );
}
