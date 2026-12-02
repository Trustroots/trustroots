import type { NextFunction, Request, Response } from 'express';
const crypto = require('crypto');
const mongoose = require('mongoose');

const MobileAuthenticationAttempt = mongoose.model(
  'MobileAuthenticationAttempt',
);

const attemptLimit = 10;
const ipAttemptLimit = 50;
const refreshIpAttemptLimit = 100;
const attemptWindowMs = 15 * 60 * 1000;
type MobileRequest = Request & {
  connection?: { remoteAddress?: string };
  body: { username?: unknown; refreshToken?: unknown };
};
type Attempt = { count: number };
type DatabaseError = Error & { code?: number };

function isLoopback(address: string | undefined): boolean {
  return (
    address === '127.0.0.1' ||
    address === '::1' ||
    address === '::ffff:127.0.0.1'
  );
}

function sourceAddress(req: MobileRequest): string {
  const directAddress =
    (req.socket && req.socket.remoteAddress) ||
    (req.connection && req.connection.remoteAddress);
  const passengerAddress =
    typeof req.get === 'function'
      ? req.get('!~Passenger-Client-Address')
      : null;

  // Passenger supplies the original address over its local app connection.
  // Production runs Passenger on loopback; deployments that replace it must
  // explicitly provide an equivalent authenticated proxy boundary here.
  // Never trust the same header from a remote client, where it could be used
  // to rotate rate-limit identities.
  if (passengerAddress && isLoopback(directAddress)) {
    return passengerAddress;
  }
  return req.ip || directAddress || 'unknown';
}

function attemptKey(
  req: MobileRequest,
  scope: string,
  identity: string,
): string {
  return crypto
    .createHash('sha256')
    .update(`${scope}\n${sourceAddress(req)}\n${identity}`)
    .digest('hex');
}

function throttle(
  scope: string,
  identityFromRequest: (req: MobileRequest) => string,
  limit = attemptLimit,
  resetOnSuccess = true,
) {
  return function (
    req: MobileRequest,
    res: Response,
    next: NextFunction,
  ): void {
    const now = new Date();
    const key = attemptKey(req, scope, identityFromRequest(req));
    const expiresAt = new Date(now.getTime() + attemptWindowMs);

    MobileAuthenticationAttempt.deleteOne({
      expiresAt: { $lte: now },
      key,
    }).then(function () {
      const increment = function (upsert: boolean): void {
        MobileAuthenticationAttempt.findOneAndUpdate(
          { key },
          {
            $inc: { count: 1 },
            $setOnInsert: { expiresAt },
          },
          { new: true, setDefaultsOnInsert: true, upsert },
        ).then(
          (attempt: Attempt | null) => incremented(null, attempt),
          (error: DatabaseError) => incremented(error, null),
        );
      };

      function incremented(
        incrementErr: DatabaseError | null,
        attempt: Attempt | null,
      ): unknown {
        if (incrementErr && incrementErr.code === 11000) {
          return increment(false);
        }
        if (incrementErr) {
          return next(incrementErr);
        }
        if (!attempt) {
          return next(new Error('Authentication attempt was not recorded.'));
        }
        if (attempt.count > limit) {
          return res
            .set('Retry-After', String(attemptWindowMs / 1000))
            .status(429)
            .send({
              code: 'rate_limited',
              message:
                'Too many authentication attempts. Please try again later.',
            });
        }

        if (resetOnSuccess) {
          res.once('finish', function (): void {
            if (res.statusCode < 400) {
              MobileAuthenticationAttempt.deleteOne({ key }).exec();
            }
          });
        }
        return next();
      }

      return increment(true);
    }, next);
  };
}

const signinByAccount = throttle(
  'signin-account',
  function (req: MobileRequest) {
    return String(req.body.username || '')
      .trim()
      .toLowerCase();
  },
);
const signinByIp = throttle(
  'signin-ip',
  function () {
    return '';
  },
  ipAttemptLimit,
);

exports.signin = function (
  req: MobileRequest,
  res: Response,
  next: NextFunction,
) {
  return signinByIp(req, res, function (err) {
    if (err) return next(err);
    return signinByAccount(req, res, next);
  });
};

exports.browserHandoff = throttle(
  'browser-handoff-ip',
  () => '',
  ipAttemptLimit,
  false,
);

exports.nativeMfa = throttle('native-mfa-ip', () => '', ipAttemptLimit, false);

const refreshByToken = throttle('refresh-token', function (req: MobileRequest) {
  return String(req.body.refreshToken || '');
});
const refreshByIp = throttle(
  'refresh-ip',
  function () {
    return '';
  },
  refreshIpAttemptLimit,
);

exports.refresh = function (
  req: MobileRequest,
  res: Response,
  next: NextFunction,
) {
  return refreshByIp(req, res, function (err) {
    if (err) return next(err);
    return refreshByToken(req, res, next);
  });
};

exports.attemptLimit = attemptLimit;
exports.ipAttemptLimit = ipAttemptLimit;
exports.refreshIpAttemptLimit = refreshIpAttemptLimit;
exports.attemptWindowMs = attemptWindowMs;
exports.sourceAddress = sourceAddress;
