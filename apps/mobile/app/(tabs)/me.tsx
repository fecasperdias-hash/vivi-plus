import { ScrollView, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/api/client';
import type { Wallet } from '@/api/types';
import { Avatar, Body, Card, CoinBadge, Row, Screen, Title } from '@/ui/components';
import { space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';

export default function Me() {
  const t = useTheme();
  const me = useAuth((s) => s.me);
  const wallet = useQuery({ queryKey: ['wallet'], queryFn: () => get<Wallet>('/v1/wallet') });
  if (!me) return null;
  const vipActive = me.vipUntil > Date.now();

  const items: { icon: keyof typeof Ionicons.glyphMap; label: string; href: Href; hint?: string }[] = [
    { icon: 'gift', label: 'Bônus e missões', href: '/rewards', hint: 'Check-in diário' },
    { icon: 'diamond', label: vipActive ? 'Sua assinatura VIP' : 'Seja VIP', href: '/vip' },
    { icon: 'time', label: 'Histórico de chamadas', href: '/history' },
    { icon: 'people', label: 'Amigos, fãs e seguindo', href: '/friends' },
    { icon: 'create', label: 'Editar perfil', href: '/edit-profile' },
    ...(me.isCreator ? [{ icon: 'wallet' as const, label: 'Meus ganhos', href: '/earnings' as Href, hint: `🪙 ${me.earnings}` }] : [{ icon: 'sparkles' as const, label: 'Tornar-se criador', href: '/creator' as Href }]),
    { icon: 'settings', label: 'Configurações', href: '/settings' },
  ];

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <Row>
          <Avatar uri={me.avatarUrl} name={me.nickname} size={72} />
          <View style={{ flex: 1 }}>
            <Title>{me.nickname}</Title>
            <Body sub>{me.isCreator ? 'Criador' : 'Membro'}{vipActive ? ' · 👑 VIP' : ''}</Body>
          </View>
        </Row>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <Body sub>Saldo</Body>
              <Text style={{ color: t.text, fontSize: 28, fontWeight: '800' }}>🪙 {wallet.data?.coins ?? me.coins}</Text>
            </View>
            <CoinBadge coins={wallet.data?.coins ?? me.coins} onPress={() => router.push('/shop')} />
          </Row>
          {!!wallet.data?.videoPasses && <Body sub style={{ marginTop: space.sm }}>🎟️ {wallet.data.videoPasses} passe(s) de vídeo grátis</Body>}
        </Card>
        <Card style={{ padding: 0 }}>
          {items.map((it, i) => (
            <Pressable key={it.label} onPress={() => router.push(it.href)} accessibilityRole="button"
              style={{ padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
              <Row>
                <Ionicons name={it.icon} size={22} color={t.primary} />
                <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>{it.label}</Text>
                {it.hint && <Body sub>{it.hint}</Body>}
                <Ionicons name="chevron-forward" size={18} color={t.sub} />
              </Row>
            </Pressable>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}
