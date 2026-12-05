import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AudioSession, LiveKitRoom, VideoTrack } from '@livekit/react-native';
import { isTrackReference, useLocalParticipant, useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Ionicons } from '@expo/vector-icons';
import type { RtcGrant } from '@/api/types';

interface Props {
  grant: RtcGrant;
  /** true: publica câmera e microfone (chamada, host da live). false: só assiste. */
  publish: boolean;
  onDisconnected?: () => void;
  onError?: (e: Error) => void;
  children?: ReactNode;
}

/** Conecta à sala do LiveKit e ativa a sessão de áudio nativa enquanto montado. */
export function RtcRoom({ grant, publish, onDisconnected, onError, children }: Props) {
  useEffect(() => {
    void AudioSession.startAudioSession();
    return () => { void AudioSession.stopAudioSession(); };
  }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      <LiveKitRoom serverUrl={grant.url} token={grant.token} connect audio={publish} video={publish ? { facingMode: 'user' } : false}
        onDisconnected={onDisconnected} onError={onError}>
        {children}
      </LiveKitRoom>
    </View>
  );
}

/** Vídeo remoto em tela cheia (primeiro participante remoto com câmera). */
export function RemoteVideo({ placeholder }: { placeholder?: ReactNode }) {
  const tracks = useTracks([Track.Source.Camera]);
  const remote = tracks.find((t) => !t.participant.isLocal && isTrackReference(t));
  if (remote && isTrackReference(remote)) return <VideoTrack trackRef={remote} style={StyleSheet.absoluteFill} objectFit="cover" />;
  return <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#0b0a18' }]}>{placeholder}</View>;
}

/** Miniatura da própria câmera. */
export function LocalPip() {
  const tracks = useTracks([Track.Source.Camera]);
  const local = tracks.find((t) => t.participant.isLocal && isTrackReference(t));
  if (!local || !isTrackReference(local)) return null;
  return <VideoTrack trackRef={local} mirror objectFit="cover" style={{ position: 'absolute', top: 60, right: 16, width: 110, height: 160, borderRadius: 14, overflow: 'hidden' }} />;
}

/** Botões de microfone e câmera ligados ao participante local. */
export function MediaControls() {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const Btn = ({ on, icon, off, label, onPress }: { on: boolean; icon: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: on ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={on ? icon : off} size={26} color={on ? '#fff' : '#111'} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 16 }}>
      <Btn on={isMicrophoneEnabled} icon="mic" off="mic-off" label="Microfone" onPress={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)} />
      <Btn on={isCameraEnabled} icon="videocam" off="videocam-off" label="Câmera" onPress={() => void localParticipant.setCameraEnabled(!isCameraEnabled)} />
    </View>
  );
}

export const Overlay = ({ children }: { children: ReactNode }) => <Text style={{ color: '#fff' }}>{children}</Text>;
