import { useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { errorMessage, get, patch } from '@/api/client';
import type { Me } from '@/api/types';
import { Body, Button, Chip, ErrorText, Field, Row, Screen } from '@/ui/components';
import { BackHeader } from '@/ui/BackHeader';
import { space } from '@/ui/theme';
import { useAuth } from '@/store/auth';

export default function EditProfile() {
  const me = useAuth((s) => s.me)!;
  const [nickname, setNickname] = useState(me.nickname);
  const [bio, setBio] = useState(me.bio);
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl ?? '');
  const [interests, setInterests] = useState(me.interests);
  const [catalog, setCatalog] = useState<{ id: string; label: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { get<{ items: { id: string; label: string }[] }>('/v1/interests').then((r) => setCatalog(r.items)).catch(() => undefined); }, []);

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const next = await patch<Me>('/v1/me', { nickname: nickname.trim(), bio: bio.trim(), avatarUrl: avatarUrl.trim() || null, interests });
      useAuth.getState().setMe(next);
      router.back();
    } catch (e) { setErr(errorMessage(e)); Alert.alert('Perfil', errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <BackHeader title="Editar perfil" />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Field label="Apelido" value={nickname} onChangeText={setNickname} maxLength={30} />
        <Field label="Sobre você" value={bio} onChangeText={setBio} maxLength={300} multiline style={{ minHeight: 90, paddingTop: 12 }} />
        <Field label="Foto de perfil (URL https)" value={avatarUrl} onChangeText={setAvatarUrl} autoCapitalize="none" keyboardType="url" />
        <View style={{ gap: space.sm }}>
          <Body sub>Interesses</Body>
          <Row style={{ flexWrap: 'wrap' }}>
            {catalog.map((i) => <Chip key={i.id} label={i.label} active={interests.includes(i.id)}
              onPress={() => setInterests((cur) => cur.includes(i.id) ? cur.filter((x) => x !== i.id) : cur.length < 10 ? [...cur, i.id] : cur)} />)}
          </Row>
        </View>
        <ErrorText>{err}</ErrorText>
        <Button label="Salvar" onPress={save} loading={busy} disabled={nickname.trim().length < 2} />
      </ScrollView>
    </Screen>
  );
}
