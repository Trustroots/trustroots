import type { MessageEmailFrequency } from '@/modules/core/shared/email-preferences.mts';
import type { ProfilePhoto } from '@/modules/users/client/utils/profile-photo';

export interface PageUser extends ProfilePhoto {
  messageEmailFrequency?: MessageEmailFrequency;
  _id?: string;
  displayName?: string;
  username: string;
}

export type PageTranslator = (
  key: string,
  options?: Record<string, unknown>,
) => string;
