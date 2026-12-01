export interface PageUser {
  messageEmailFrequency?: import('@/modules/core/shared/email-preferences.mts').MessageEmailFrequency;
  _id?: string;
  displayName?: string;
  username: string;
}

export type PageTranslator = (
  key: string,
  options?: Record<string, unknown>,
) => string;
