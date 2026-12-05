import { useState } from 'react';
import { Alert, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { errorMessage, post } from '@/api/client';
import type { Me } from '@/api/types';
import { Body, Button, Card, Field, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space } from '@/ui/theme';
import { useAuth } from '@/store/auth';

export default function Creator() {
  const [price, setPrice] = useState('60');
  const [busy, setBusy] = useState(false);
  const n = Number.parseInt(price, 10);
  const valid = Number.isInteger(n) && n >= 0 && n <= 5000;

  const apply = async () => {
    setBusy(true);
    try {
      const me = await post<Me>('/v1/me/creator', { callPrice: n });
      useAuth.getState().setMe(me);
      Alert.alert('Pronto', 'Você agora é criador.');
      router.back();
    } catch (e) { Alert.alert('Criador', errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <BackHeader title="Tornar-se criador" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <Card>
          <Body>Criadores recebem uma parte do valor das chamadas e dos presentes e podem fazer lives.</Body>
          <Body sub style={{ marginTop: space.sm }}>Você define o preço por minuto das suas chamadas. Todos os usuários são pessoas reais: é proibido usar bots, perfis falsos ou fingir ser outra pessoa.</Body>
        </Card>
        <Field label="Preço por minuto (moedas)" value={price} onChangeText={setPrice} keyboardType="number-pad" maxLength={4} error={valid ? undefined : 'Informe um valor entre 0 e 5000.'} />
        <Button label="Ativar perfil de criador" onPress={apply} loading={busy} disabled={!valid} />
      </ScrollView>
    </Screen>
  );
}
