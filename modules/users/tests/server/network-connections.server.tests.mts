import { expect } from 'vitest';
import {
  NETWORKS,
  connectionSearchKey,
  connectionUrl,
  currentConnections,
  normaliseIdentifier,
  parseConnectionSearch,
} from '../../shared/network-connections.ts';

describe('network connections shared helpers', function () {
  it('defines the supported network identifiers and labels', function () {
    expect(
      NETWORKS.map((network: (typeof NETWORKS)[number]) => network.id),
    ).toEqual([
      'couchers',
      'bewelcome',
      'couchsurfing',
      'warmshowers',
      'servas',
      'nostr',
      'facebook',
      'twitter',
      'github',
      'email',
    ]);
  });

  it('extracts all current connection fields and omits empty values', function () {
    expect(
      currentConnections({
        extSitesCouchers: '  Coucher  ',
        extSitesBW: '',
        extSitesCS: 'cs-name',
        extSitesWS: null,
        extSitesServas: 'household/Family',
        nostrNpub: 'NPUB-KEY',
        additionalProvidersData: {
          facebook: { id: 'opaque/ID' },
          twitter: { screen_name: 'member' },
          github: { login: 'GitHub-Name' },
        },
      }),
    ).toEqual([
      { network: 'couchers', identifier: 'Coucher' },
      { network: 'couchsurfing', identifier: 'cs-name' },
      { network: 'servas', identifier: 'household/Family' },
      { network: 'nostr', identifier: 'NPUB-KEY' },
      { network: 'facebook', identifier: 'opaque/ID' },
      { network: 'twitter', identifier: 'member' },
      { network: 'github', identifier: 'GitHub-Name' },
    ]);
  });

  it('normalises case-insensitive networks and preserves Servas paths and Facebook IDs', function () {
    expect(normaliseIdentifier('couchers', '  MixedName ')).toBe('mixedname');
    expect(normaliseIdentifier('nostr', 'NPUB-KEY')).toBe('npub-key');
    expect(normaliseIdentifier('servas', ' /household/Family/ ')).toBe(
      'household/Family',
    );
    expect(normaliseIdentifier('facebook', ' Opaque/ID ')).toBe('Opaque/ID');
    expect(connectionSearchKey('servas', 'household/Family')).toBe(
      'servas:household/Family',
    );
  });

  it('builds profile links for every network', function () {
    const examples: Array<
      [(typeof NETWORKS)[number]['id'], string, string | null]
    > = [
      ['couchers', 'Member Name', 'https://couchers.org/user/member%20name'],
      ['bewelcome', 'Member', 'https://www.bewelcome.org/members/member'],
      ['couchsurfing', 'Member', 'https://www.couchsurfing.com/people/member'],
      ['warmshowers', 'Member', 'https://www.warmshowers.org/users/member'],
      ['servas', 'household/Family', 'https://servas.org/household/Family'],
      ['nostr', 'NPUB-KEY', null],
      ['facebook', 'OpaqueID', 'https://www.facebook.com/OpaqueID'],
      ['twitter', 'Member', 'https://x.com/member'],
      ['github', 'Member', 'https://github.com/member'],
    ];
    examples.forEach(([network, identifier, expected]) => {
      expect(connectionUrl(network, identifier)).toBe(expected);
    });
  });

  it('parses supported profile URLs into identifiers', function () {
    const examples: Array<[(typeof NETWORKS)[number]['id'], string, string]> = [
      ['couchers', 'https://couchers.org/user/Member', 'member'],
      ['bewelcome', 'https://www.bewelcome.org/members/Member', 'member'],
      ['couchsurfing', 'https://couchsurfing.com/people/Member', 'member'],
      ['warmshowers', 'https://warmshowers.org/users/Member', 'member'],
      ['servas', 'https://servas.org/household/Family', 'household/Family'],
      ['facebook', 'https://facebook.com/SomeID', 'SomeID'],
      ['facebook', 'https://www.facebook.com/profile.php?id=SomeID', 'SomeID'],
      ['twitter', 'https://x.com/Member', 'member'],
      ['github', 'https://github.com/Member', 'member'],
    ];
    examples.forEach(([network, input, expected]) => {
      expect(parseConnectionSearch(network, input)).toBe(expected);
    });
  });

  it('returns null for empty, unsupported, malformed, or non-profile URLs', function () {
    expect(parseConnectionSearch('github', '') === null).toBe(true);
    expect(parseConnectionSearch('nostr', 'https://njump.me/') === null).toBe(
      true,
    );
    expect(
      parseConnectionSearch('github', 'https://example.test/member') === null,
    ).toBe(true);
    expect(
      parseConnectionSearch('github', 'https://github.com/') === null,
    ).toBe(true);
    expect(parseConnectionSearch('github', 'https://%') === null).toBe(true);
    expect(
      parseConnectionSearch('github', 'https://github.com/%ZZ') === null,
    ).toBe(true);
    expect(parseConnectionSearch('servas', 'https://servas.org/')).toBe(null);
    expect(parseConnectionSearch('servas', ' Household/Family ')).toBe(
      'Household/Family',
    );
  });
});
