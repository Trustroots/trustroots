import { createFileRoute } from '@tanstack/react-router';
import ProfileEditNetworks from '@/modules/users/client/components/ProfileEditNetworks.component';
import { requireAuth, withUser } from '../route-options';

export const Route = createFileRoute('/profile/edit/networks')({
  staticData: { title: 'Edit Profile networks' },
  beforeLoad: requireAuth,
  // Clearing the signer callback must preserve the restored network draft.
  remountDeps: () => undefined,
  component: withUser(ProfileEditNetworks),
});
