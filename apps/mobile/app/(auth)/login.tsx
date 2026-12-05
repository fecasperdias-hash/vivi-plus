import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { Body, Button, ErrorText, Field, Screen, Title } from '@/ui/components';
import { space } from '@/ui/theme';
import { useAuth } from '@/store/auth';
import { errorMessage } from '@/api/client';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setErr(null);
    try { await useAuth.getState().login(email.trim(), password); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
          <Title>Entrar</Title>
          <Field label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
          <Field label="Senha" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" />
          <ErrorText>{err}</ErrorText>
          <Button label="Entrar" onPress={submit} loading={busy} disabled={!email || password.length < 8} />
          <Body sub style={{ textAlign: 'center' }} >Não tem conta?</Body>
          <Button label="Criar conta" kind="ghost" onPress={() => router.replace('/(auth)/register')} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
