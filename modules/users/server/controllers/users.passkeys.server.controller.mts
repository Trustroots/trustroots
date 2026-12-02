import passkeys from '../services/passkey.server.service.mts';
import type { PasskeyRequest } from '../services/passkey.server.service.mts';
import mfaService from '../services/mfa.server.service.mts';
import profile from './users.profile.server.controller.mts';

type ControllerRequest = PasskeyRequest & {
  login(user: unknown, callback: (error: Error | null) => void): void;
};

type ControllerResponse = {
  set(name: string, value: string): ControllerResponse;
  vary(value: string): ControllerResponse;
  status(code: number): ControllerResponse;
  json(body: unknown): ControllerResponse;
};

export function handler(operation: keyof typeof passkeys, login = false) {
  return async function passkeyRequest(
    req: ControllerRequest,
    res: ControllerResponse,
  ) {
    res.set('Cache-Control', 'no-store');
    res.vary('Cookie');
    try {
      const result = await passkeys[operation](req);
      if (login) {
        return req.login(result, (error: Error | null) => {
          if (error)
            return res
              .status(503)
              .json({ message: 'Could not complete sign-in.' });
          mfaService.recordBrowserSignin(req);
          return res.json(profile.sanitizeOwnProfile(result));
        });
      }
      return res.json(result);
    } catch (error: unknown) {
      const failure = error as Error & { status?: number };
      const status = failure.status || 400;
      return res.status(status).json({
        message: failure.status
          ? failure.message
          : 'Passkey request was not accepted. Try again.',
      });
    }
  };
}

export default {
  list: handler('list'),
  registrationOptions: handler('registrationOptions'),
  register: handler('register'),
  authenticationOptions: handler('authenticationOptions'),
  adminConfirmationOptions: handler('adminConfirmationOptions'),
  authenticate: handler('authenticate', true),
  remove: handler('remove'),
};
