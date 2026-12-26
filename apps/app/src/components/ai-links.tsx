import { t, type MessageKey } from '@eq/i18n';
import { router } from 'expo-router';
import { Row } from './kit';
import { Button, type IconName } from './ui';

const actions: Record<string, { label: MessageKey; tab: string; icon: IconName }> = {
  voice: { label: 'ai.voice', tab: 'capture', icon: 'mic-outline' },
  scan: { label: 'ai.scan', tab: 'capture', icon: 'scan-outline' },
  analyze: { label: 'ai.analyze', tab: 'insights', icon: 'sparkles-outline' },
};

/** Asystent w kontekście ekranu, na którym zwykle jest potrzebny. */
export function AiLinks({ show }: { show: (keyof typeof actions)[] }) {
  return (
    <Row>
      {show.map((key) => (
        <Button key={key} compact variant="ghost" icon={actions[key]!.icon} title={t(actions[key]!.label)} onPress={() => router.push(`/assistant?tab=${actions[key]!.tab}`)} />
      ))}
    </Row>
  );
}
