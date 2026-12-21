interface Window {
  user?: {
    _id?: string;
    id?: string;
    public?: boolean;
    roles?: string[];
    username?: string;
    languages?: string[];
    [key: string]: unknown;
  } | null;
  settings?: {
    gravatarFallbackHost?: string;
    mapbox?: { publicKey?: string };
    flashTimeout?: number;
    limits?: {
      maximumExperienceFeedbackPublicLength?: number;
      maxOfferValidFromNow?: import('date-fns').Duration;
    };
    maxUploadSize?: number;
    profileMinimumLength?: number;
    referencesEnabled?: boolean;
    [key: string]: unknown;
  };
  env?: string;
  title?: string;
  isNativeMobileApp?: boolean;
}

declare const process: {
  env: Record<string, string | undefined>;
};

declare module '*.svg' {
  const url: string;
  export default url;
}
