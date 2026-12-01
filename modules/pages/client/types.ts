import type { ProfilePhoto } from '@/modules/users/client/utils/profile-photo';

export interface PageUser extends ProfilePhoto {
  _id?: string;
  displayName?: string;
  username: string;
}

export type PageTranslator = (
  key: string,
  options?: Record<string, unknown>,
) => string;
