import { normaliseMastodonProfileUrl } from '../../../shared/mastodon-profile.ts';

describe('normaliseMastodonProfileUrl', () => {
  it.each([
    'https://social.example.org/@fictional_member',
    'https://community.example.net/@Fictional2/',
    '',
  ])('accepts and trims %j', url => {
    expect(normaliseMastodonProfileUrl('  ' + url + '  ')).toBe(url);
  });

  it.each([
    null,
    42,
    'http://social.example.org/@fictional',
    'javascript:void(0)',
    '//social.example.org/@fictional',
    '@fictional@social.example.org',
    'https://name:password@social.example.org/@fictional',
    'https://social.example.org/@fictional?',
    'https://social.example.org/@fictional#',
    'https://social.example.org/@fictional/123',
    'https://social.example.org/@fictional@other.example.org',
    'https://social.example.org/@fictional.member',
    'https://social.example.org/@fictional%2Fmember',
    'https://social.example.org/a/../@fictional',
    'https://social.example.org\\/@fictional',
    'https://invalid:port/@fictional',
  ])('rejects %j', value => {
    expect(normaliseMastodonProfileUrl(value)).toBeUndefined();
  });
});
