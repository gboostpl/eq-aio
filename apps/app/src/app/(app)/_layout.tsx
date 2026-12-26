import { Stack } from 'expo-router';
import { Shell } from '../../components/shell';
import { ContextProvider } from '../../lib/context';

export default function AppLayout() {
  return (
    <ContextProvider>
      <Shell>
        <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />
      </Shell>
    </ContextProvider>
  );
}
