import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Body, Button, Chip, ErrorText, Field, Row, Screen, Title } from '@/ui/components';
import { space } from '@/ui/theme';
import { useAuth } from '@/store/auth';
import { errorMessage, get } from '@/api/client';
import { ageFromBirth, isValidDate } from '@/lib/date';

const GENDERS = [['male', 'Homem'], ['female', 'Mulher'], ['other', 'Outro']] as const;

/** Cadastro em 3 passos: conta → perfil (com checagem 18+) → interesses. */
export default function Register() {
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [gender, setGender] = useState<string>('unspecified');
  const [birth, setBirth] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<{ id: string; label: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { get<{ items: { id: string; label: string }[] }>('/v1/interests').then((r) => setCatalog(r.items)).catch(() => undefined); }, []);

  const birthIso = birth.length === 10 ? `${birth.slice(6)}-${birth.slice(3, 5)}-${birth.slice(0, 2)}` : '';
  const birthOk = isValidDate(birthIso);
  const adult = birthOk && ageFromBirth(birthIso) >= 18;

  const canNext = step === 0 ? /\S+@\S+\.\S+/.test(email) && password.length >= 8
    : step === 1 ? nickname.trim().length >= 2 && gender !== 'unspecified' && adult : true;

  const finish = async () => {
    setBusy(true); setErr(null);
    try {
      await useAuth.getState().register({ email: email.trim(), password, nickname: nickname.trim(), gender, birthDate: birthIso, country: 'BR', interests });
    } catch (e) { setErr(errorMessage(e)); setBusy(false); }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
          <Body sub>Passo {step + 1} de 3</Body>
          {step === 0 && (<>
            <Title>Crie sua conta</Title>
            <Field label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <Field label="Senha (mínimo 8 caracteres)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
          </>)}
          {step === 1 && (<>
            <Title>Sobre você</Title>
            <Field label="Apelido" value={nickname} onChangeText={setNickname} maxLength={30} />
            <View style={{ gap: space.sm }}>
              <Body sub>Gênero</Body>
              <Row>{GENDERS.map(([v, l]) => <Chip key={v} label={l} active={gender === v} onPress={() => setGender(v)} />)}</Row>
            </View>
            <Field label="Data de nascimento (DD/MM/AAAA)" value={birth} onChangeText={(v) => setBirth(maskDate(v))} keyboardType="number-pad" maxLength={10}
              error={birth.length === 10 && !birthOk ? 'Data inválida' : birthOk && !adult ? 'É preciso ter 18 anos ou mais.' : undefined} />
          </>)}
          {step === 2 && (<>
            <Title>Seus interesses</Title>
            <Body sub>Escolha até 10 para encontrarmos conversas melhores.</Body>
            <Row style={{ flexWrap: 'wrap' }}>
              {catalog.map((i) => <Chip key={i.id} label={i.label} active={interests.includes(i.id)}
                onPress={() => setInterests((cur) => cur.includes(i.id) ? cur.filter((x) => x !== i.id) : cur.length < 10 ? [...cur, i.id] : cur)} />)}
            </Row>
          </>)}
          <ErrorText>{err}</ErrorText>
          <Button label={step < 2 ? 'Continuar' : 'Concluir'} onPress={step < 2 ? () => setStep(step + 1) : finish} disabled={!canNext} loading={busy} />
          {step > 0 && <Button label="Voltar" kind="ghost" onPress={() => setStep(step - 1)} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function maskDate(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
}
