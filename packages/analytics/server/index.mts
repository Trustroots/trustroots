/**
 * Server product events, sent to Umami's `/api/send` endpoint through the
 * official `@umami/node` client. Use it only for events the browser cannot
 * report; browser events go through `@trustroots/analytics/client`.
 */
import { Umami, type UmamiPayload } from '@umami/node';
import type {
  AnalyticsEventArgs,
  AnalyticsEventName,
} from '../shared/events.ts';

const DELIVERY_TIMEOUT_MS = 1000;

/** The official client's transport has no timeout or cancellation option. */
class BoundedUmami extends Umami {
  async send(payload: UmamiPayload, type: 'event' | 'identify' = 'event') {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.options.hostUrl}/api/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': `Mozilla/5.0 Umami/${process.version}`,
        },
        body: JSON.stringify({ type, payload }),
        signal: controller.signal,
      });
      // No response data is needed; release the connection even if the body stalls.
      // Stryker disable next-line OptionalChaining: track also resolves if an empty response throws during cleanup.
      await response.body?.cancel();
      return response;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export type ServerAnalyticsOptions = {
  /** `umami.enabled` from the application configuration. */
  enabled?: boolean;
  /** Origin of the Umami service, e.g. `https://1p.trustroots.org`. */
  hostUrl: string;
  /** `umami.websiteId` from the application configuration. */
  websiteId: string;
  /** Host name the events are recorded under, e.g. `www.trustroots.org`. */
  hostname: string;
};

export type RequestHeaders = Record<string, string | string[] | undefined>;

export type ServerAnalytics = {
  /**
   * Record a product event for a request. Resolves once delivery has been
   * attempted (with a one-second deadline) and never rejects; skipped when
   * analytics is disabled or the request asks not to be tracked.
   */
  track<Name extends AnalyticsEventName>(
    headers: RequestHeaders,
    name: Name,
    ...args: AnalyticsEventArgs<Name>
  ): Promise<void>;
};

function headerValue(
  headers: RequestHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  return (Array.isArray(value) ? value[0] : value)?.trim();
}

/** Whether the request sends Do-Not-Track or Global Privacy Control. */
export function requestsNoTracking(headers: RequestHeaders): boolean {
  return (
    headerValue(headers, 'dnt') === '1' ||
    headerValue(headers, 'sec-gpc') === '1'
  );
}

export function createServerAnalytics(
  options: ServerAnalyticsOptions,
): ServerAnalytics {
  const client =
    options.enabled === false
      ? undefined
      : new BoundedUmami({
          hostUrl: options.hostUrl,
          websiteId: options.websiteId,
        });

  return {
    async track(headers, name, ...[data]) {
      if (!client || requestsNoTracking(headers)) return;
      try {
        await client.track({
          website: options.websiteId,
          hostname: options.hostname,
          name,
          data,
        });
      } catch {
        // Analytics delivery must never break the request that reports it.
      }
    },
  };
}
