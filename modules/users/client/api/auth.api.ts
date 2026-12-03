import { api } from '@trustroots/core/http-client';
import { solveSigninChallenge } from '../utils/signin-challenge';
import type { SignupExperience } from '../../shared/signup-experience';

export interface SigninCredentials {
  username: string;
  password: string;
}

export interface SignupCredentials extends SigninCredentials {
  ageConfirmed: boolean;
  email: string;
  firstName: string;
  lastName?: string;
  hostingExperience?: SignupExperience;
  stayingExperience?: SignupExperience;
  [key: string]: unknown;
}

export interface PasswordDetails {
  newPassword: string;
  verifyPassword: string;
}

export interface AuthenticatedUser {
  _id: string;
  username: string;
  email?: string;
  roles?: string[];
  [key: string]: unknown;
}

export interface MfaChallenge {
  mfaRequired: true;
  passkeyAvailable?: boolean;
}

export async function signin(
  credentials: SigninCredentials,
): Promise<AuthenticatedUser | MfaChallenge> {
  try {
    return await api.post('/api/auth/signin', credentials);
  } catch (error) {
    const response = (
      error as {
        response?: {
          status?: number;
          data?: { signinChallenge?: { token: string; difficulty: number } };
        };
      }
    ).response;
    if (response?.status !== 429 || !response.data?.signinChallenge)
      throw error;
    const signinProof = await solveSigninChallenge(
      response.data.signinChallenge,
    );
    return await api.post('/api/auth/signin', {
      ...credentials,
      signinProof,
    });
  }
}

export async function verifyMfa(code: string): Promise<AuthenticatedUser> {
  return api.post('/api/auth/mfa/verify', { code });
}

export async function signup(
  credentials: SignupCredentials,
): Promise<AuthenticatedUser> {
  return api.post('/api/auth/signup', credentials);
}

export async function getSession(): Promise<{ userId: string | null }> {
  return api.get('/api/auth/session', { timeout: 10000 });
}

export interface SignupValidationResponse {
  valid?: boolean;
  message?: string;
  username?: string;
  required?: boolean;
  minlength?: boolean;
  maxlength?: boolean;
  pattern?: boolean;
}

export async function validateSignup(
  payload: Partial<SignupCredentials>,
): Promise<SignupValidationResponse> {
  return api.post('/api/auth/signup/validate', payload);
}

export type ConfirmEmailResponse = {
  profileMadePublic?: boolean;
} & ({ mfaRequired: true } | { mfaRequired?: false; user: AuthenticatedUser });

export interface EmailConfirmationDetails {
  currentEmail: string;
  newEmail: string;
  signup: boolean;
}

export async function cancelEmailChange(
  token: string,
): Promise<{ currentEmail: string }> {
  return api.post(`/api/auth/confirm-email/${token}/cancel`);
}

export async function getEmailConfirmationDetails(
  token: string,
): Promise<EmailConfirmationDetails> {
  return api.get(`/api/auth/confirm-email/${token}/details`);
}

export async function confirmEmail(
  token: string,
): Promise<ConfirmEmailResponse> {
  return api.post(`/api/auth/confirm-email/${token}`);
}

export async function forgotPassword(credentials: {
  username: string;
}): Promise<{ message: string }> {
  return api.post('/api/auth/forgot', credentials);
}

export async function resetPassword(
  token: string,
  passwordDetails: PasswordDetails,
): Promise<AuthenticatedUser | MfaChallenge> {
  return api.post(`/api/auth/reset/${token}`, passwordDetails);
}

export async function removeProfile(token: string): Promise<unknown> {
  return api.delete(`/api/users/remove/${token}`, {
    data: { token },
  });
}
