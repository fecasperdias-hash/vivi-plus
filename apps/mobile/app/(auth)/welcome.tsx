import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Body, Button, Screen } from '@/ui/components';
import { font, space, useTheme } from '@/ui/theme';
import { APP_NAME } from '@/config';

export default function Welcome() {
  const t = useTheme();
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ flex: 1, padding: space.xl, justifyContent: 'space-between' }}>
        <View style={{ marginTop: 80, gap: space.md }}>
          <Text style={{ fontSize: 56 }}>✨</Text>
          <Text style={{ color: t.text, fontSize: 40, fontWeight: '900' }}>{APP_NAME}</Text>
          <Text style={{ color: t.sub, fontSize: font.h2, lineHeight: 28 }}>Conheça pessoas de verdade em chamadas de vídeo e lives. Sem robôs, sem perfis falsos.</Text>
        </View>
        <View style={{ gap: space.md }}>
          <Button label="Criar conta" onPress={() => router.push('/(auth)/register')} />
          <Button label="Já tenho conta" kind="ghost" onPress={() => router.push('/(auth)/login')} />
          <Body sub style={{ textAlign: 'center' }}>Apenas para maiores de 18 anos. Ao continuar você concorda com os Termos e a Política de Privacidade.</Body>
        </View>
      </View>
    </Screen>
  );
}
