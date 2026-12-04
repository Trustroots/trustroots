import type { Express, Request, Response } from 'express';
import userAuthentication from './../controllers/users.authentication.server.controller.mts';
import userPassword from './../controllers/users.password.server.controller.mts';
import targetedRequestLimit from '../../../core/server/middleware/targeted-request-limit.server.middleware.mts';
import signinChallenge from '../services/signin-challenge.server.service.mts';

/**
 * Module dependencies.
 */

type RouteHandler = (...arguments_: never[]) => unknown;
interface RouteChain {
  all(...handlers: RouteHandler[]): RouteChain;
  get(...handlers: RouteHandler[]): RouteChain;
  post(...handlers: RouteHandler[]): RouteChain;
}
interface RouteApplication {
  route(path: string): RouteChain;
}

export default function (expressApp: Express) {
  const app = expressApp as unknown as RouteApplication;
  // Confirm users email
  app
    .route('/api/auth/cancel-email-change')
    .post(userAuthentication.cancelEmailChange);
  app
    .route('/api/auth/confirm-email/:token/cancel')
    .post(userAuthentication.cancelEmailChange);
  app
    .route('/api/auth/confirm-email/:token/details')
    .get(userAuthentication.emailConfirmationDetails);
  app
    .route('/api/auth/confirm-email/:token')
    .get(userAuthentication.validateEmailToken)
    .post(userAuthentication.confirmEmail);

  // Resend email confirmation
  app
    .route('/api/auth/resend-confirmation')
    .post(
      targetedRequestLimit.resendConfirmation,
      userAuthentication.resendConfirmation,
    );

  // Setting up the users password api
  app
    .route('/api/auth/forgot')
    .post(targetedRequestLimit.forgotPassword, userPassword.forgot);
  app
    .route('/api/auth/reset/:token')
    .get(userPassword.validateResetToken)
    .post(targetedRequestLimit.resetPassword, userPassword.reset);

  // Setting up the users authentication api
  app
    .route('/api/auth/signup')
    .post(targetedRequestLimit.signup, userAuthentication.signup);
  app
    .route('/api/auth/signup/validate')
    .post(userAuthentication.signupValidation);
  app
    .route('/api/auth/signin')
    .post(
      targetedRequestLimit.signin,
      signinChallenge,
      userAuthentication.signin,
    );
  app
    .route('/api/auth/mfa/verify')
    .post(targetedRequestLimit.mfaVerify, userAuthentication.verifyMfa);
  app.route('/api/auth/session').get(userAuthentication.session);
  app
    .route('/api/auth/signout')
    .get((_req: Request, res: Response) => res.sendStatus(405))
    .post(userAuthentication.signout);

  // Validate username
}
