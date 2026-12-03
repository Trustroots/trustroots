import { api } from '@trustroots/core/http-client';

export interface MfaStatus {
  enabled: boolean;
  recoveryCodesRemaining: number;
}

export interface MfaSetup {
  provisioningUri: string;
  expires: string;
}

export interface MfaRecoveryCodes {
  recoveryCodes: string[];
}

export async function getMfaStatus(): Promise<MfaStatus> {
  return api.get('/api/users/mfa');
}

export async function beginMfaEnrollment(
  currentPassword: string,
): Promise<MfaSetup> {
  return api.post('/api/users/mfa/enrol', {
    currentPassword,
  });
}

export async function verifyMfaEnrollment(
  code: string,
): Promise<
  MfaRecoveryCodes & { enabled: true; user: Record<string, unknown> }
> {
  return api.post('/api/users/mfa/enrol/verify', { code });
}

export async function regenerateMfaRecoveryCodes(
  currentPassword: string,
  code: string,
): Promise<MfaRecoveryCodes> {
  return api.post('/api/users/mfa/recovery-codes', {
    currentPassword,
    code,
  });
}

export async function disableMfa(
  currentPassword: string,
  code: string,
): Promise<{ enabled: false }> {
  return api.post('/api/users/mfa/disable', {
    currentPassword,
    code,
  });
}
