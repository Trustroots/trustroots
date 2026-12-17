import { expect } from 'vitest';
import signupSafety from './../../../server/services/signup-safety.server.service.mts';

describe('Signup safety service', () => {
  it('matches each configured keyword case-insensitively', () => {
    expect(
      signupSafety.matchSignupProfile({
        firstName: 'TrustRoots',
        lastName: 'System',
        displayName: 'Support volunteer',
        username: 'ordinary-member',
      }),
    ).toEqual(['support', 'system', 'trustroots']);
  });

  it('does not inspect passwords or flag unrelated identifying text', () => {
    expect(
      signupSafety.matchSignupProfile({
        firstName: 'Mira',
        lastName: 'Example',
        displayName: 'Mira Example',
        username: 'mira-example',
        password: 'trustroots',
      }),
    ).toEqual([]);
    expect(
      signupSafety.matchSignupProfile({ firstName: 'Sup', lastName: 'port' }),
    ).toEqual([]);
  });
});
