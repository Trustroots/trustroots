import type { NextFunction, Request, Response } from 'express';
import type { ReactNode } from 'react';

const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const mongoose = require('mongoose');
const { createElement: h, Fragment } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const config = require('../../../../config/config.mts').default;
const mobileMember = require('../presenters/mobile-member.server.presenter.cts');
const mobileSession = require('../services/mobile-session.server.service.cts');

const Handoff = mongoose.model('MobileBrowserHandoff');
const User = mongoose.model('User');
const confirmationPath = '/auth/mobile/confirm/';
const lifetimeMs = 5 * 60 * 1000;
const challengePattern = /^[A-Za-z0-9_-]{43}$/;
const statePattern = /^[A-Za-z0-9_-]{22,128}$/;
const requestPattern = /^[a-f0-9]{64}$/;
const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;

type BrowserUser = {
  _id?: unknown;
  username?: string;
  roles?: string[];
  mfaEnabled?: boolean;
  authVersion?: number | null;
  $locals?: { mfaVerified?: boolean };
};

type BrowserSession = {
  browserSigninAt?: number;
  mobileHandoffCsrf?: unknown;
};

type HandoffRequest = {
  user?: BrowserUser;
  session: BrowserSession;
  params: { requestId?: string };
  body?: { csrf?: unknown };
};

type ExchangeRequest = {
  body: {
    code?: unknown;
    codeVerifier?: unknown;
    platform?: unknown;
  };
};

type MobileHandoff = {
  platform: 'ios' | 'android';
  state: string;
  codeChallenge: string;
  createdAt: Date;
  authVersion?: number;
  mfaVerified?: boolean;
  user: unknown;
};

function platformCallback(platform: unknown): string | null {
  if (platform === 'ios') return 'org.trustroots.mobile://auth/complete';
  if (platform === 'android' && config.domain === 'www.trustroots.org') {
    return 'https://www.trustroots.org/mobile-auth/complete';
  }
  return null;
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value);
}

function setPrivateHeaders(res: Response): Response {
  return res
    .set('Cache-Control', 'no-store')
    .set('Referrer-Policy', 'no-referrer');
}

function page(
  res: Response,
  status: number,
  title: string,
  ...content: ReactNode[]
) {
  const html = renderToStaticMarkup(
    h(
      'html',
      { lang: 'en' },
      h(
        'head',
        null,
        h('meta', { charSet: 'utf-8' }),
        h('meta', {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1',
        }),
        h('title', null, title + ' · Trustroots'),
      ),
      h('body', null, h('main', null, h('h1', null, title), ...content)),
    ),
  );
  return res
    .status(status)
    .type('html')
    .send('<!DOCTYPE html>' + html);
}

function unavailable(res: Response) {
  return page(
    res,
    400,
    'Could not continue sign-in',
    h('p', null, 'Start again from the Trustroots app.'),
  );
}

function signinPath(id: string): string {
  const params = new URLSearchParams({
    continue: 'true',
    returnTo: confirmationPath + id,
  });
  return `/signin?${params}`;
}

function latestBrowserUser(
  req: Pick<HandoffRequest, 'user' | 'session'>,
  handoff: Pick<MobileHandoff, 'createdAt'>,
): BrowserUser | null {
  const user = req.user;
  return user &&
    user.roles &&
    !user.roles.includes('suspended') &&
    req.session.browserSigninAt! > handoff.createdAt.getTime() &&
    (user.mfaEnabled !== true || user.$locals?.mfaVerified === true)
    ? user
    : null;
}

function pendingRequest(id: string) {
  return {
    _id: id,
    expiresAt: { $gt: new Date() },
    codeHash: { $exists: false },
  };
}

function digest(value: string, encoding: 'hex' | 'base64url'): string {
  return createHash('sha256').update(value).digest(encoding);
}

const start = async function (req: Request, res: Response) {
  setPrivateHeaders(res);
  const { platform, code_challenge: codeChallenge, state } = req.query;
  if (
    !platformCallback(platform) ||
    !matches(codeChallenge, challengePattern) ||
    !matches(state, statePattern)
  ) {
    return unavailable(res);
  }
  const id = randomBytes(32).toString('hex');
  const createdAt = new Date();
  await Handoff.create({
    _id: id,
    platform,
    codeChallenge,
    state,
    createdAt,
    expiresAt: new Date(createdAt.getTime() + lifetimeMs),
  });
  return res.redirect(303, signinPath(id));
};

const confirmation = async function (req: HandoffRequest, res: Response) {
  setPrivateHeaders(res);
  const { requestId } = req.params;
  if (!matches(requestId, requestPattern)) return unavailable(res);
  const id = String(requestId);
  const handoff = (await Handoff.findOne(
    pendingRequest(id),
  )) as MobileHandoff | null;
  if (!handoff || !platformCallback(handoff.platform)) return unavailable(res);
  const user = latestBrowserUser(req, handoff);
  if (!user) return res.redirect(303, signinPath(id));
  if (!matches(req.session.mobileHandoffCsrf, requestPattern)) {
    req.session.mobileHandoffCsrf = randomBytes(32).toString('hex');
  }
  const csrf = req.session.mobileHandoffCsrf;
  const platformName = handoff.platform === 'ios' ? 'iOS' : 'Android';
  // Trustroots usernames are alphanumeric, but validate legacy records too.
  const identity = /^[a-z0-9]+$/i.test(user.username!)
    ? h(Fragment, null, ' ', h('strong', null, user.username))
    : null;
  // A same-origin POST needs its Origin header. The approval page has no code.
  res.set('Referrer-Policy', 'same-origin');
  return page(
    res,
    200,
    'Confirm app sign-in',
    h(
      'p',
      null,
      'Continue with your signed-in Trustroots account',
      identity,
      ' on ' + platformName + '.',
    ),
    h('p', null, 'Only confirm if you started sign-in in the Trustroots app.'),
    h(
      'form',
      { method: 'post', action: confirmationPath + id },
      h('input', { type: 'hidden', name: 'csrf', value: csrf }),
      h('button', { type: 'submit' }, 'Confirm app sign-in'),
    ),
  );
};

const androidFallback = function (_req: Request, res: Response) {
  setPrivateHeaders(res);
  return page(
    res,
    200,
    'Open Trustroots on Android',
    h(
      'p',
      null,
      'If the app did not open, allow Trustroots to open supported links in Android Settings, then start sign-in again from the app.',
    ),
  );
};

const issue = async function (
  req: HandoffRequest & { body: { csrf?: unknown } },
  res: Response,
) {
  setPrivateHeaders(res);
  const { requestId } = req.params;
  const csrf = req.body?.csrf;
  const expected = req.session.mobileHandoffCsrf;
  if (
    !matches(csrf, requestPattern) ||
    !matches(expected, requestPattern) ||
    !timingSafeEqual(Buffer.from(csrf), Buffer.from(expected))
  ) {
    return res
      .status(403)
      .send('App sign-in confirmation expired. Start again from the app.');
  }
  if (!matches(requestId, requestPattern)) return unavailable(res);
  const id = String(requestId);
  const handoff = (await Handoff.findOne(
    pendingRequest(id),
  )) as MobileHandoff | null;
  if (!handoff) return unavailable(res);
  const callback = platformCallback(handoff.platform);
  const user = latestBrowserUser(req, handoff);
  if (!callback || !user) return unavailable(res);

  const code = randomBytes(32).toString('base64url');
  const claimed = await Handoff.findOneAndUpdate(pendingRequest(id), {
    $set: {
      codeHash: digest(code, 'hex'),
      user: user._id,
      authVersion: user.authVersion ?? 0,
      mfaVerified: user.mfaEnabled === true,
    },
  });
  if (!claimed) return unavailable(res);

  const destination = new URL(callback);
  destination.search = new URLSearchParams({
    code,
    state: handoff.state,
  }).toString();
  return page(
    res,
    200,
    'Return to Trustroots',
    h('p', null, h('a', { href: destination.href }, 'Open the Trustroots app')),
  );
};

function invalidExchange(res: Response) {
  return res.status(401).json({
    code: 'authentication_required',
    message: 'Start sign-in again from the Trustroots app.',
  });
}

const exchange = async function (
  req: ExchangeRequest,
  res: Response,
  next: NextFunction,
) {
  setPrivateHeaders(res);
  const { code, codeVerifier, platform } = req.body || {};
  if (
    !platformCallback(platform) ||
    !matches(code, challengePattern) ||
    !matches(codeVerifier, verifierPattern)
  ) {
    return invalidExchange(res);
  }
  const handoff = await Handoff.findOneAndDelete({
    platform: String(platform),
    codeHash: digest(String(code), 'hex'),
    codeChallenge: digest(String(codeVerifier), 'base64url'),
    expiresAt: { $gt: new Date() },
  });
  if (!handoff) return invalidExchange(res);

  const user = (await User.findById(handoff.user)) as BrowserUser | null;
  if (
    !user ||
    user.roles!.includes('suspended') ||
    (user.authVersion ?? 0) !== handoff.authVersion ||
    (user.mfaEnabled === true && handoff.mfaVerified !== true)
  ) {
    return invalidExchange(res);
  }
  return mobileSession.createBrowserVerified(
    user,
    handoff.mfaVerified === true,
    (error: Error | null, tokens: Record<string, unknown> | null) => {
      if (error) return next(error);
      return res.json({ ...tokens, member: mobileMember.currentMember(user) });
    },
  );
};

module.exports = { start, confirmation, androidFallback, issue, exchange };
