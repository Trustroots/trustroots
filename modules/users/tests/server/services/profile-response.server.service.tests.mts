import { expect } from 'vitest';
import * as esmService from '../../../server/services/profile-response.server.service.mts';
import type {
  MiniProfile,
  OwnProfile,
  PublicProviderIdentities,
  UpdateProfileRequest,
} from '../../../shared/profile.js';

const hasRuntimeField = (value: object, field: string): boolean =>
  Object.hasOwn(value, field);

const {
  selectProfileUpdateFields,
  selectProfileResponse,
  selectMiniProfileResponse,
}: typeof import('./../../../server/services/profile-response.server.service.mts') =
  esmService;

describe('Service: profile-response', function () {
  const profile: OwnProfile<string, Date> & {
    lastIpHash: string;
    lastIpAddress: string;
    pushRegistration: Array<{ token: string }>;
    providerData: Array<{ accessToken: string }>;
    futurePrivateField: string;
    additionalProvidersData: PublicProviderIdentities & {
      facebook: { id: string; accessToken: string };
      twitter: { screen_name: string; accessToken: string };
      github: { login: string; accessToken: string };
    };
  } = {
    _id: 'fictional-user-id',
    username: 'fictional-member',
    extSitesServas: 'household/fictional-host',
    extSitesHitchwikiMaps: 'fictional-hiker',
    extSitesHitchwiki: 'fictional-editor',
    displayName: 'Fictional Member',
    firstName: 'Fictional',
    lastName: 'Member',
    email: 'member@example.test',
    emailTemporary: 'pending@example.test',
    newsletter: true,
    locale: 'en',
    provider: 'local',
    blocked: ['fictional-blocked-id'],
    usernameUpdated: new Date('2025-01-01T00:00:00.000Z'),
    usernameUpdateAllowed: true,
    updated: new Date('2025-01-02T00:00:00.000Z'),
    passwordUpdated: new Date('2025-01-03T00:00:00.000Z'),
    avatarVersion: '0123456789abcdef0123456789abcdef',
    lastIpHash: 'a'.repeat(64),
    lastIpAddress: '192.0.2.1',
    pushRegistration: [{ token: 'fictional-push-token' }],
    providerData: [{ accessToken: 'fictional-provider-token' }],
    futurePrivateField: 'must stay private',
    additionalProvidersData: {
      facebook: { id: 'fictional-facebook-id', accessToken: 'private' },
      twitter: { screen_name: 'fictional-twitter', accessToken: 'private' },
      github: { login: 'fictional-github', accessToken: 'private' },
    },
  };

  it('queries only the approved public profile fields', function () {
    expect(esmService.profileQueryFields).toContain(
      'additionalProvidersData.facebook.id',
    );
    expect(esmService.profileQueryFields).toContain('avatarVersion');
    expect(esmService.profileQueryFields).toContain('extSitesServas');
    expect(esmService.profileQueryFields).toContain('extSitesHitchwikiMaps');
    expect(esmService.profileQueryFields).toContain('extSitesHitchwiki');
    expect(esmService.profileQueryFields).not.toContain('lastIpHash');
    expect(esmService.profileQueryFields).not.toContain('lastIpAddress');
    expect(esmService.profileQueryFields).not.toContain('pushRegistration');
  });

  it('selects only persisted profile update fields and leaves email to its flow', function () {
    const mixedUpdate: UpdateProfileRequest & {
      emailTemporary: string;
      providerData: { accessToken: string };
    } = {
      firstName: 'Fictional',
      newsletter: false,
      email: 'member@example.test',
      emailTemporary: 'pending@example.test',
      providerData: { accessToken: 'private' },
    };
    expect(selectProfileUpdateFields(mixedUpdate)).toStrictEqual({
      firstName: 'Fictional',
      newsletter: false,
    });

    const update = selectProfileUpdateFields({ description: undefined });
    expect(update).toStrictEqual({ description: undefined });
  });

  it('omits every editable field absent from the update request', function () {
    expect(selectProfileUpdateFields({})).toStrictEqual({});
  });

  it('selects each accepted editable field', function () {
    const request = {
      firstName: 'Fictional',
      lastName: 'Member',
      tagline: 'A fictional profile',
      description: 'A fictional description',
      birthdate: '1990-01-01',
      gender: 'nonbinary',
      languages: ['en'],
      locationLiving: 'Fictional city',
      locationFrom: 'Fictional region',
      username: 'fictional-member',
      extSitesCouchers: 'fictional-couchers',
      extSitesBW: 'fictional-bw',
      extSitesCS: 'fictional-cs',
      extSitesWS: 'fictional-ws',
      extSitesServas: 'household/fictional-host',
      extSitesHitchwikiMaps: 'fictional-hiker',
      extSitesHitchwiki: 'fictional-editor',
      nostrNpub: 'fictional-npub',
      avatarSource: 'gravatar',
      avatarUploaded: false,
      newsletter: false,
      locale: 'en',
      email: 'member@example.test',
    };

    expect(selectProfileUpdateFields(request)).toStrictEqual({
      firstName: 'Fictional',
      lastName: 'Member',
      tagline: 'A fictional profile',
      description: 'A fictional description',
      birthdate: '1990-01-01',
      gender: 'nonbinary',
      languages: ['en'],
      locationLiving: 'Fictional city',
      locationFrom: 'Fictional region',
      username: 'fictional-member',
      extSitesCouchers: 'fictional-couchers',
      extSitesBW: 'fictional-bw',
      extSitesCS: 'fictional-cs',
      extSitesWS: 'fictional-ws',
      extSitesServas: 'household/fictional-host',
      extSitesHitchwikiMaps: 'fictional-hiker',
      extSitesHitchwiki: 'fictional-editor',
      nostrNpub: 'fictional-npub',
      avatarSource: 'gravatar',
      avatarUploaded: false,
      newsletter: false,
      locale: 'en',
    });
  });

  it('returns only public fields for another member', function () {
    const response = esmService.selectProfileResponse(profile, false);

    expect(response.username).toBe('fictional-member');
    expect(response.extSitesServas!).toBe('household/fictional-host');
    expect(response.extSitesHitchwikiMaps!).toBe('fictional-hiker');
    expect(response.extSitesHitchwiki!).toBe('fictional-editor');
    expect(response.avatarVersion!).toBe('0123456789abcdef0123456789abcdef');
    const providerIdentities = response.additionalProvidersData!;
    expect(providerIdentities.facebook!.id!).toBe('fictional-facebook-id');
    expect(providerIdentities.twitter!.screen_name!).toBe('fictional-twitter');
    expect(providerIdentities.github!.login!).toBe('fictional-github');
    for (const field of [
      'email',
      'emailTemporary',
      'newsletter',
      'locale',
      'provider',
      'blocked',
      'usernameUpdated',
      'usernameUpdateAllowed',
      'updated',
      'passwordUpdated',
      'lastIpHash',
      'lastIpAddress',
      'pushRegistration',
      'providerData',
      'futurePrivateField',
    ]) {
      expect(hasRuntimeField(response, field)).toBe(false);
    }
  });

  it('keeps account-editing fields for the account holder only', function () {
    const response = esmService.selectProfileResponse(profile, true);
    expect(response.avatarVersion!).toBe('0123456789abcdef0123456789abcdef');

    for (const field of [
      'firstName',
      'lastName',
      'email',
      'emailTemporary',
      'newsletter',
      'locale',
      'provider',
      'blocked',
      'usernameUpdated',
      'usernameUpdateAllowed',
    ]) {
      expect(hasRuntimeField(response, field)).toBe(true);
    }
    expect(hasRuntimeField(response, 'futurePrivateField')).toBe(false);
    expect(hasRuntimeField(response, 'lastIpHash')).toBe(false);
    expect(hasRuntimeField(response, 'lastIpAddress')).toBe(false);
    expect(hasRuntimeField(response, 'pushRegistration')).toBe(false);
    expect(hasRuntimeField(response, 'providerData')).toBe(false);
  });

  it('returns only the approved mini-profile identity fields', function () {
    const miniInput: MiniProfile<string, unknown> & {
      public: boolean;
      roles: string[];
      email: string;
      futureField: string;
      additionalProvidersData: PublicProviderIdentities & {
        facebook: { id: string; accessToken: string };
      };
    } = {
      _id: 'fictional-user-id',
      id: 'fictional-user-id',
      username: 'fictional-member',
      displayName: 'Fictional Member',
      avatarSource: 'gravatar',
      avatarUploaded: false,
      avatarVersion: '0123456789abcdef0123456789abcdef',
      emailHash: 'fictional-hash',
      additionalProvidersData: {
        facebook: { id: 'fictional-facebook-id', accessToken: 'private' },
      } as PublicProviderIdentities & {
        facebook: { id: string; accessToken: string };
      },
      public: true,
      roles: ['admin'],
      blocked: ['fictional-blocked-id'],
      email: 'member@example.test',
      futureField: 'must stay private',
    };
    const mini = selectMiniProfileResponse(miniInput);

    expect(mini.username).toBe('fictional-member');
    const miniProviders = mini.additionalProvidersData!;
    expect(miniProviders.facebook!.id!).toBe('fictional-facebook-id');
    expect(hasRuntimeField(miniProviders.facebook!, 'accessToken')).toBe(false);
    for (const field of ['public', 'roles', 'email', 'futureField']) {
      expect(hasRuntimeField(mini, field)).toBe(false);
    }
    expect(mini.blocked!).toEqual(['fictional-blocked-id']);
  });

  it('omits provider identities when they are absent from a profile', function () {
    const profileWithoutProviders = {
      ...profile,
      additionalProvidersData: {},
    };
    const publicProfile = selectProfileResponse(profileWithoutProviders, false);
    const miniProfile = selectMiniProfileResponse(profileWithoutProviders);

    expect(publicProfile.additionalProvidersData!).toEqual({});
    expect(miniProfile.additionalProvidersData!).toEqual({});

    const profileWithoutProviderField = {
      ...profile,
      additionalProvidersData: undefined,
    };
    const publicProfileWithoutProviders = selectProfileResponse(
      profileWithoutProviderField,
      false,
    );
    const miniProfileWithoutProviders = selectMiniProfileResponse(
      profileWithoutProviderField,
    );
    expect(
      publicProfileWithoutProviders.additionalProvidersData === undefined,
    ).toBe(true);
    expect(
      miniProfileWithoutProviders.additionalProvidersData === undefined,
    ).toBe(true);
  });
});
