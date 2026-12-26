import { useLocalSearchParams } from 'expo-router';
import { Thread } from '../../../components/thread';

export default function ThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Thread key={id} id={id} />;
}
