import { Redirect } from 'expo-router';
import { Organization } from '../../components/organization';
import { useAppContext } from '../../lib/context';

export default function CurrentOrganization() {
  const { membership } = useAppContext();
  if (!membership) return <Redirect href="/orgs" />;
  return <Organization key={membership.organizationId} id={membership.organizationId} />;
}
