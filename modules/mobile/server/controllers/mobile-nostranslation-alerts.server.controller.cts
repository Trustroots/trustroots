import type { NextFunction, Request, Response } from 'express';

const config = require('../../../../config/config.mts').default;
const targetedRequestLimit =
  require('../../../core/server/middleware/targeted-request-limit.server.middleware.mts').default;
const {
  listPendingTranslationAlerts,
  newTranslationAlertChallenge,
  registerTranslationAlert,
  unregisterTranslationAlert,
} = require('../services/nostranslation-alert-registration.server.service.mts');
const {
  translationAlertConfiguration,
} = require('../services/nostranslation-alert-transport.server.service.mts');

type MobileRequest = {
  mobileUser: { _id: unknown };
  mobileSession: { _id: unknown; refreshExpiresAt: Date };
  body?: { transport?: unknown };
};

function registrationScope(req: MobileRequest) {
  return {
    user: req.mobileUser._id,
    session: req.mobileSession._id,
    refreshExpiresAt: req.mobileSession.refreshExpiresAt,
  };
}

const allowWrite = function (
  req: MobileRequest,
  res: Response,
  next: NextFunction,
) {
  if (!config.featureFlags.nostranslationAlerts) return res.sendStatus(404);
  return targetedRequestLimit.nostranslationAlertWrite(req, res, next);
};

const challenge = async function (req: MobileRequest, res: Response) {
  const event = await newTranslationAlertChallenge(
    registrationScope(req),
    req.body,
  );
  if (!event)
    return res
      .status(400)
      .json({ message: 'Invalid notification registration.' });
  return res.json({ event });
};

const configuration = function (_req: Request, res: Response) {
  return res.json(
    config.featureFlags.nostranslationAlerts
      ? translationAlertConfiguration()
      : { androidVapidKey: null, ios: false },
  );
};

const register = async function (req: MobileRequest, res: Response) {
  const accepted = await registerTranslationAlert(
    registrationScope(req),
    req.body,
  );
  if (!accepted)
    return res
      .status(400)
      .json({ message: 'Invalid notification registration proof.' });
  return res.status(204).end();
};

const unregister = async function (req: MobileRequest, res: Response) {
  const accepted = await unregisterTranslationAlert(
    registrationScope(req),
    req.body?.transport,
  );
  if (!accepted)
    return res.status(400).json({ message: 'Invalid transport key.' });
  return res.status(204).end();
};

const pending = async function (req: MobileRequest, res: Response) {
  if (!config.featureFlags.nostranslationAlerts) return res.sendStatus(404);
  const events = await listPendingTranslationAlerts(
    registrationScope(req),
    req.body?.transport,
  );
  if (!events)
    return res.status(400).json({ message: 'Invalid transport key.' });
  return res.json({ events });
};

module.exports = {
  allowWrite,
  challenge,
  configuration,
  register,
  unregister,
  pending,
};
