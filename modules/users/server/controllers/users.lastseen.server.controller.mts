import mongoose, { type UpdateQuery } from 'mongoose';
import type { NextFunction, Request, Response } from 'express';
import { milliseconds } from 'date-fns';
import net from 'net';
import { hashIpAddress } from '../../../core/server/services/ip-hash.server.service.mts';
import config from './../../../../config/config.mts';
import type {
  UserServerDocument,
  UserServerRecord,
} from '../models/user.server.types.mts';

/**
 * Module dependencies.
 */

interface LastSeenRequest extends Request {
  user?: UserServerDocument;
  memberView?: boolean;
}

const User = mongoose.model<UserServerRecord>('User');
function getClientIpAddress(req: Request): string | undefined {
  // Passenger creates this secure header after Nginx has restored a Cloudflare
  // visitor address. Do not trust ordinary forwarding headers from clients.
  const passengerClientAddress = req.get('!~Passenger-Client-Address');
  const clientIpAddress = passengerClientAddress || req.ip;
  // Stryker disable next-line ConditionalExpression: net.isIP() returns 0 for any non-string, so the typeof guard is redundant; this also ignores the whole-condition mutant starting here, which the invalid-address test would kill
  return typeof clientIpAddress === 'string' && net.isIP(clientIpAddress)
    ? clientIpAddress
    : undefined;
}

/**
 * When user is logged in, update her last seen to Now in database
 */
const updateLastSeen = function (
  req: LastSeenRequest,
  _res: Response,
  next: NextFunction,
): void {
  // is user logged in?
  if (req.user && !req.memberView) {
    // has enough time passed since the last update?
    const expectedTimeToPass = milliseconds(
      config.limits.timeToUpdateLastSeenUser,
    );
    const isTimePassed =
      !req.user.seen ||
      Date.now() - req.user.seen.getTime() > expectedTimeToPass;
    const clientIpHash = hashIpAddress(getClientIpAddress(req));
    const hasChangedIpHash =
      clientIpHash && clientIpHash !== req.user.lastIpHash;
    if (isTimePassed || hasChangedIpHash) {
      // Keep the activity timestamp rate-limited, but never leave a changed
      // address stale merely because the last-seen interval has not elapsed.
      const update: UpdateQuery<UserServerRecord> = {};
      if (isTimePassed) {
        update.seen = new Date();
      }
      if (hasChangedIpHash) {
        update.lastIpHash = clientIpHash;
      }
      User.findByIdAndUpdate(req.user.id, update).then(function () {
        next();
      }, next);
    } else {
      return next();
    }
  } else {
    return next();
  }
};
updateLastSeen.getClientIpAddress = getClientIpAddress;
export default updateLastSeen;
/** @esmNamed */
export { getClientIpAddress };
