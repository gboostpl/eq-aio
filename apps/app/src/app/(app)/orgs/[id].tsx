import { useLocalSearchParams } from 'expo-router';
import { Organization } from '../../../components/organization';

export default function OrganizationPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Organization id={id} back />;
}
