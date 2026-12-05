import { Pressable, Text } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Row } from './components';
import { space, useTheme } from './theme';

export function BackHeader({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Row style={{ padding: space.lg }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12}>
        <Ionicons name="chevron-back" size={26} color={t.text} />
      </Pressable>
      <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: '800' }}>{title}</Text>
    </Row>
  );
}
