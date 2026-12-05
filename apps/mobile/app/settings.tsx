import { Alert, Linking, Pressable, ScrollView, Text } from 'react-native';
import { router } from 'expo-router';
import { del, errorMessage } from '@/api/client';
import { Body, Card, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space, useTheme } from '@/ui/theme';
import { useAuth } from '@/store/auth';
import Constants from 'expo-constants';

export default function Settings() {
  const t = useTheme();

  const Item = ({ label, onPress, danger }: { label: string; onPress: () => void; danger?: boolean }) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ padding: space.lg, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <Text style={{ color: danger ? t.danger : t.text, fontSize: 16 }}>{label}</Text>
    </Pressable>
  );

  const deleteAccount = () => Alert.alert('Excluir conta', 'Seus dados pessoais serão apagados e esta ação não pode ser desfeita. Moedas não utilizadas serão perdidas.', [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Excluir', style: 'destructive', onPress: async () => {
      try { await del('/v1/me'); await useAuth.getState().logout(); } catch (e) { Alert.alert('Conta', errorMessage(e)); }
    } },
  ]);

  return (
    <Screen>
      <BackHeader title="Configurações" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <Card style={{ padding: 0 }}>
          <Item label="Usuários bloqueados" onPress={() => router.push('/blocked')} />
          <Item label="Política de Privacidade" onPress={() => Linking.openURL('https://example.com/privacy')} />
          <Item label="Termos de Serviço" onPress={() => Linking.openURL('https://example.com/terms')} />
        </Card>
        <Card style={{ padding: 0 }}>
          <Item label="Sair" onPress={() => useAuth.getState().logout()} />
          <Item label="Excluir conta" danger onPress={deleteAccount} />
        </Card>
        <Body sub style={{ textAlign: 'center' }}>Versão {Constants.expoConfig?.version ?? '0.1.0'}</Body>
      </ScrollView>
    </Screen>
  );
}
