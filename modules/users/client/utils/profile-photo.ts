import type { PublicProfile } from '../../shared/profile';

export type ProfilePhoto = Pick<
  PublicProfile,
  'avatarSource' | 'avatarUploaded' | 'emailHash'
>;

export function hasProfilePhoto(profile: ProfilePhoto): boolean {
  return (
    (profile.avatarSource === 'local' && Boolean(profile.avatarUploaded)) ||
    (profile.avatarSource === 'gravatar' && Boolean(profile.emailHash))
  );
}
