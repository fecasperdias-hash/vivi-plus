import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ReactNode } from 'react';
import { font, radius, space, useTheme } from './theme';
import type { Presence } from '@/api/types';

export function Screen({ children, style, edges = ['top'] }: { children: ReactNode; style?: ViewStyle; edges?: ('top' | 'bottom')[] }) {
  const t = useTheme();
  return <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: t.bg }, style]}>{children}</SafeAreaView>;
}

export function Title({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text accessibilityRole="header" style={{ color: t.text, fontSize: font.title, fontWeight: '800' }}>{children}</Text>;
}

export function Body({ children, sub, style, numberOfLines }: { children: ReactNode; sub?: boolean; style?: object; numberOfLines?: number }) {
  const t = useTheme();
  return <Text numberOfLines={numberOfLines} style={[{ color: sub ? t.sub : t.text, fontSize: sub ? font.small : font.body }, style]}>{children}</Text>;
}

export function Button({ label, onPress, kind = 'primary', loading, disabled, icon }: {
  label: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'accent'; loading?: boolean; disabled?: boolean; icon?: ReactNode;
}) {
  const t = useTheme();
  const bg = kind === 'primary' ? t.primary : kind === 'accent' ? t.accent : kind === 'danger' ? t.danger : 'transparent';
  const fg = kind === 'ghost' ? t.primary : '#fff';
  const off = disabled || loading;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off }} disabled={off} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.85 : 1, borderColor: kind === 'ghost' ? t.line : 'transparent', borderWidth: kind === 'ghost' ? 1 : 0 }]}>
      {loading ? <ActivityIndicator color={fg} /> : <>{icon}<Text style={{ color: kind === 'primary' ? t.primaryText : fg, fontWeight: '700', fontSize: font.body }}>{label}</Text></>}
    </Pressable>
  );
}

export function Field({ label, error, ...rest }: TextInputProps & { label: string; error?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ color: t.sub, fontSize: font.small, fontWeight: '600' }}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={t.sub} {...rest}
        style={[s.input, { backgroundColor: t.card, color: t.text, borderColor: error ? t.danger : t.line }]} />
      {error ? <Text style={{ color: t.danger, fontSize: font.small }}>{error}</Text> : null}
    </View>
  );
}

export function Avatar({ uri, name, size = 48 }: { uri?: string | null; name: string; size?: number }) {
  const t = useTheme();
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.line }} accessibilityLabel={`Foto de ${name}`} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.primary, fontWeight: '800', fontSize: size * 0.4 }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

export function StatusDot({ status }: { status?: Presence }) {
  const t = useTheme();
  const color = status === 'online' ? t.success : status === 'busy' ? t.gold : t.sub;
  return <View accessibilityLabel={status ?? 'offline'} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }}
      style={{ paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.pill, backgroundColor: active ? t.primary : t.chip }}>
      <Text style={{ color: active ? t.primaryText : t.primary, fontWeight: '600', fontSize: font.small }}>{label}</Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[{ backgroundColor: t.card, borderRadius: radius.lg, padding: space.lg, borderColor: t.line, borderWidth: 1 }, style]}>{children}</View>;
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.md }, style]}>{children}</View>;
}

export function Empty({ text }: { text: string }) {
  return <View style={{ padding: space.xxl, alignItems: 'center' }}><Body sub>{text}</Body></View>;
}

export function ErrorText({ children }: { children?: string | null }) {
  const t = useTheme();
  return children ? <Text accessibilityRole="alert" style={{ color: t.danger, fontSize: font.small }}>{children}</Text> : null;
}

export function CoinBadge({ coins, onPress }: { coins: number; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityLabel={`${coins} moedas. Abrir loja`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: t.chip, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill }}>
      <Text>🪙</Text><Text style={{ color: t.text, fontWeight: '700' }}>{coins}</Text><Text style={{ color: t.primary, fontWeight: '800' }}>+</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  btn: { minHeight: 50, borderRadius: radius.pill, paddingHorizontal: space.xl, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.sm },
  input: { minHeight: 50, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: space.lg, fontSize: font.body },
});
