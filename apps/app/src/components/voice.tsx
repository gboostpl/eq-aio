import { t } from '@eq/i18n';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useState } from 'react';
import { Platform } from 'react-native';
import { api } from '../lib/api';
import { Button, Notice } from './ui';

/** Nagranie → transkrypcja na serwerze → tekst do sprawdzenia przez użytkownika. */
export function VoiceButton({ onText }: { onText: (text: string) => void }) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [state, setState] = useState<'idle' | 'recording' | 'sending'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setError(null);
    try {
      if (state === 'idle') {
        const { granted } = await requestRecordingPermissionsAsync();
        if (!granted) return setError(t('ai.noMic'));
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        return setState('recording');
      }
      setState('sending');
      await recorder.stop();
      const uri = recorder.uri!;
      const form = new FormData();
      if (Platform.OS === 'web') {
        const blob = await (await fetch(uri)).blob();
        form.append('file', blob, 'nagranie.webm');
      } else {
        form.append('file', { uri, name: 'nagranie.m4a', type: 'audio/mp4' } as unknown as Blob);
      }
      onText((await api<{ text: string }>('POST', '/v1/ai/transcribe', form)).text);
      setState('idle');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('error.generic'));
      setState('idle');
    }
  }

  return (
    <>
      <Button title={state === 'recording' ? t('ai.stopRecording') : t('ai.record')} variant="secondary" busy={state === 'sending'} onPress={() => void toggle()} />
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}
