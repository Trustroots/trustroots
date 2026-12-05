import type { NextFunction, Request, Response } from 'express';
import speakingurl from 'speakingurl';
import mongoose from 'mongoose';
import validator from 'validator';
import type { UserServerRecord } from '../../../users/server/models/user.server.types.mts';
import log from '@trustroots/logger';
import errorService from './../../../core/server/services/error.server.service.mts';
import config from './../../../../config/config.mts';
import statService, {
  type StatObject,
} from './../../../stats/server/services/stats.server.service.mts';

type EventCallback = (error?: Error | null) => void;
type SparkpostEvent = { msys?: Record<string, Record<string, unknown>> };

// Stryker disable next-line StringLiteral: any non-credential string, like the empty one, parses to undefined and is denied identically
function parseBasicAuth(header = '') {
  const encoded = /^ *Basic +([a-z0-9+/]+={0,2}) *$/i.exec(header)?.[1];
  if (
    !encoded ||
    encoded.length % 4 === 1 ||
    (encoded.endsWith('=') && encoded.length % 4 !== 0)
  ) {
    return undefined;
  }
  const decoded = Buffer.from(encoded, 'base64').toString();
  const colon = decoded.indexOf(':');
  if (colon === -1) return undefined;
  return { name: decoded.slice(0, colon), pass: decoded.slice(colon + 1) };
}

const service = {} as {
  receiveBatch: (req: Request, res: Response) => unknown;
  processUnsubscribe: (event: SparkpostEvent, callback: EventCallback) => void;
  processAndSendMetrics: (
    event: SparkpostEvent,
    callback: EventCallback,
  ) => void;
  basicAuthenticate: (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => unknown;
};

/**
 * This module is used to receive incoming SparkPost events
 *
 * Note that `bodyParser.json()` has a default limit of 100kb.
 * If you need to process larger requets, you need to change that.
 * @link https://github.com/expressjs/body-parser#bodyparserjsonoptions
 */

/**
 * Receive Sparkpost events webhook batch
 *
 * From SparkPost's view:
 * - Any webhook batch that does not receive an HTTP 200 response will
 *   be retried for a total of 4 hours before the data is discarded.
 * - Webhooks posting to this endpoint will timeout after 10 seconds.
 * - Each webhook batch contains the header X-MessageSystems-Batch-ID, which
 *   is useful for auditing and prevention of processing duplicate batches.
 *
 * @link https://www.sparkpost.com/blog/webhooks-beyond-the-basics/
 * @link https://developers.sparkpost.com/api/webhooks.html
 * @link https://support.sparkpostelite.com/customer/en/portal/articles/2232381-sparkpost-event-and-metrics-definitions
 *
 * @todo Prevent processing duplicate batches.
 */
service.receiveBatch = async function (req, res) {
  if (!Array.isArray(req.body) || !req.body.length) {
    return res.status(400).send({
      message: errorService.getErrorMessageByKey('bad-request'),
    });
  }

  try {
    await Promise.all(
      req.body.map(async (event: SparkpostEvent) => {
        await new Promise<void>((resolve, reject) => {
          service.processUnsubscribe(event, error => {
            if (error) reject(error);
            else resolve();
          });
        });
        // Metrics are best effort; newsletter consent must be persisted first.
        await new Promise<void>(resolve => {
          service.processAndSendMetrics(event, () => resolve());
        });
      }),
    );
  } catch {
    return res.status(503).send({
      message: 'Could not process SparkPost unsubscribe events.',
    });
  }
  return res.status(200).end();
};

/** Persist newsletter opt-outs before acknowledging the provider's batch. */
service.processUnsubscribe = function (event, callback) {
  const unsubscribe = event.msys?.unsubscribe_event;
  if (
    !unsubscribe ||
    (unsubscribe.type !== 'list_unsubscribe' &&
      unsubscribe.type !== 'link_unsubscribe')
  ) {
    return callback();
  }

  const recipient = unsubscribe.rcpt_to;
  if (typeof recipient !== 'string' || !validator.isEmail(recipient.trim())) {
    return callback();
  }

  mongoose
    .model<UserServerRecord>('User')
    .updateOne(
      { email: recipient.trim().toLowerCase(), newsletter: true },
      { $set: { newsletter: false } },
    )
    .exec()
    .then(() => callback(), callback);
};

/**
 * Process event and send it to InfluxDB
 */
service.processAndSendMetrics = function (event, callback) {
  // When adding a webhook, Sparkpost sends us `[{"msys":{}}]`
  const { msys } = event;
  if (!msys || Object.keys(msys).length === 0) {
    return callback();
  }

  // we changed fields to meta
  // only numbers can be saved as count/value in stathat, so every string value must be either tag (saved) or meta (ignored)
  const meta = {
    country: '',
    campaignId: '',
  };
  const tags: { category?: string; type?: string } = {};

  // Validate against these event categories
  // E.g. `{ msys: message_event: { } }`
  const eventCategories = [
    'message_event',
    'relay_event',
    'track_event',
    'gen_event',
    'unsubscribe_event',
  ];

  // Validate against these event types
  // E.g. `{ msys: message_event: { type: 'bounce' } }`
  const eventTypes = [
    'injection',
    'delivery',
    'policy_Rejection',
    'delay',
    'bounce',
    'out_of_band',
    'spam_complaint',
    'generation_failure',
    'generation_rejection',
    'policy_rejection',
    'sms_status',
    'link_unsubscribe',
    'list_unsubscribe',
    'relay_delivery',
    'relay_injection',
    'relay_rejection',
    'relay_tempfail',
    'relay_permfail',
    'open',
    'click',
  ];

  // Get what's in first key of `msys` object
  const eventCategory = Object.keys(msys)[0]!;
  const eventData = Reflect.get(msys, eventCategory);

  // Get what's the `type` of that event
  const eventType = eventData?.type;

  // Validate event category
  tags.category = eventCategories.find(category => category === eventCategory);

  // Validate event type
  tags.type = eventTypes.find(type => type === eventType);

  // Didn't validate, don't continue
  if (!tags.category || !tags.type) {
    log('error', 'Could not validate SparkPost event webhook.', {
      type: eventType,
      category: eventCategory,
    });
    return callback();
  }

  // Add campaign id to meta if present
  const campaignId = eventData.campaign_id;
  // Stryker disable next-line ConditionalExpression: speakingurl returns an empty string for non-strings, which is also the default
  if (typeof campaignId === 'string') {
    // "Slugify" `campaignId` to ensure we don't get any carbage
    // Allows only `A-Za-z0-9_-`
    meta.campaignId = speakingurl(campaignId, {
      // Stryker disable next-line StringLiteral: speakingurl falls back to its default '-' separator when given an empty one
      separator: '-',
      // char that replaces the whitespaces
      maintainCase: false,
      // don't maintain case
      truncate: 255, // truncate to 255 chars
    });
  }

  // Add country if present
  const country = (eventData?.geo_ip as { country?: unknown } | undefined)
    ?.country;
  if (typeof country === 'string' && country.length <= 3) {
    meta.country = country.replace(/\W/g, '').toUpperCase();
  }
  const statObj: StatObject = {
    namespace: 'transactionalEmailEvent',
    counts: {
      count: 1,
    },
    tags,
    meta,
  };

  // Set `time` field to event's timestamp
  const timestamp = eventData?.timestamp as string | undefined;
  if (timestamp) {
    statObj.time = new Date(parseInt(timestamp, 10) * 1000);
  }

  // send the stats via generalized stat api
  statService.stat(statObj, callback);
};

/**
 * Basic authentication middleware
 */
service.basicAuthenticate = function (req, res, next) {
  const credentials = parseBasicAuth(req.headers.authorization);
  const enabled = config.sparkpostWebhook.enabled;

  // Access denied
  if (
    !credentials ||
    enabled !== true ||
    credentials.name !== config.sparkpostWebhook.username ||
    credentials.pass !== config.sparkpostWebhook.password
  ) {
    res.set('WWW-Authenticate', 'Basic realm="Knock Knock"');
    return res.status(401).send({
      message: 'Access denied',
    });
  }

  // Access granted
  return next();
};
export default service;
/** @esmNamed */
export const basicAuthenticate = service.basicAuthenticate;
/** @esmNamed */
export const processAndSendMetrics = service.processAndSendMetrics;
/** @esmNamed */
export const receiveBatch = service.receiveBatch;
/** @esmNamed */
export const processUnsubscribe = service.processUnsubscribe;
