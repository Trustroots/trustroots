import {
  matrixProfileLink,
  normaliseMatrixUserId,
  normaliseSignalUsername,
} from '../../../shared/profile-contacts.ts';

describe('Matrix profile contacts', () => {
  it.each([
    '',
    '@member:example.org',
    '@team/member+1:Chat.Example.org:8448',
    '@member:example.org.',
    '@member:192.0.2.1',
    '@member:[2001:db8::1]',
  ])('accepts and trims %j', id => {
    expect(normaliseMatrixUserId('  ' + id + '  ')).toBe(id);
  });

  it.each([
    null,
    42,
    '#room:example.org',
    '@member',
    '@member:https://example.org',
    '@member:example.org/path',
    '@member:example.org?foo',
    '@member:example.org:65536',
    '@member:[2001:::1]',
    '@member:-example.org',
    '@member:example..org',
    '@' + 'a'.repeat(244) + ':example.org',
  ])('rejects %j', value => {
    expect(normaliseMatrixUserId(value)).toBeUndefined();
  });

  it('encodes the user ID as a single permalink segment', () => {
    expect(matrixProfileLink('@team/member+1:example.org')).toBe(
      'https://matrix.to/#/%40team%2Fmember%2B1%3Aexample.org',
    );
  });
});

describe('Signal usernames', () => {
  it.each(['', 'alice.42', 'ALICE_123.4567'])('accepts and trims %j', value => {
    expect(normaliseSignalUsername('  ' + value + '  ')).toBe(value);
  });

  it.each([
    null,
    42,
    'alice.1',
    '@alice.42',
    '+15555550100',
    'https://signal.me/#eu/example',
  ])('rejects %j', value => {
    expect(normaliseSignalUsername(value)).toBeUndefined();
  });
});
