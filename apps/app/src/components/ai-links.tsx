import { t, type MessageKey } from '@eq/i18n';
import { router } from 'expo-router';
import { Row } from './kit';
import { Button } from './ui';

const actions: Record<string, { label: MessageKey; tab: string }> = {
  voice: { label: 'ai.voice', tab: 'capture' },
  scan: { label: 'ai.scan', tab: 'capture' },
  analyze: { label: 'ai.analyze', tab: 'insights' },
};

/** Skróty do asystenta z ekranów, na których zwykle są potrzebne. */
export function AiLinks({ show }: { show: (keyof typeof actions)[] }) {
  return (
    <Row>
      {show.map((key) => (
        <Button key={key} title={t(actions[key]!.label)} variant="secondary" onPress={() => router.push(`/assistant?tab=${actions[key]!.tab}`)} />
      ))}
    </Row>
  );
}
