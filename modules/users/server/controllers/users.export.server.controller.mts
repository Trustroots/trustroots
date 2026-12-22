import log from '@trustroots/logger';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';
import * as canonical from '../services/data-export-canonical.server.service.mts';
import * as signing from '../services/data-export-signing.server.service.mts';
import type { NextFunction, Response } from 'express';
import type {
  ProfileRequest,
  ProfileResponse,
  ReadReplyStats,
} from './users.profile.server.contracts.mts';
import type { UserServerDocument } from '../models/user.server.types.mts';
import profiles from './users.profile.server.controller.mts';

interface ExportRecord {
  [field: string]: unknown;
}

type ExportRequest = ProfileRequest & { user: UserServerDocument };

interface ExportTribe {
  [field: string]: unknown;
  _id?: unknown;
  slug?: unknown;
  label?: unknown;
}

interface ExportMembership {
  tribe?: unknown;
  since?: unknown;
}

interface ExportProfileRecord {
  member?: ExportMembership[] | null;
}

interface MiddlewareResponse {
  status(code: number): MiddlewareResponse;
  send(body: unknown): MiddlewareResponse;
  json(body: unknown): MiddlewareResponse;
}

type ExportMiddleware = (
  req: ExportRequest,
  res: ProfileResponse,
  next: NextFunction,
  value: string,
) => unknown;

interface UserExportService {
  download(
    services: {
      readReplyStats: ReadReplyStats;
      memberData: readonly MemberDataProvider[];
    },
    req: ExportRequest,
    res: Response,
  ): Promise<void>;
  buildExportFilename(username: unknown, exportedAt: Date): string;
  circlesFromProfile(profile: unknown): ExportRecord[];
}

const service = {} as UserExportService;
const EXPORT_USERNAME = /^(?=.*[0-9a-z])[0-9a-z.\-_]{3,34}$/;

function formatExportStamp(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${year}${month}${day}-${hours}${minutes}`;
}

function buildExportFilename(username: unknown, exportedAt: Date): string {
  const stamp = formatExportStamp(exportedAt);
  // Stryker disable next-line StringLiteral: any fallback with a space or '!' fails EXPORT_USERNAME, as '' does
  const safeUsername = String(username || '').toLowerCase();
  if (EXPORT_USERNAME.test(safeUsername)) {
    return `trustroots-data-${safeUsername}-${stamp}.json`;
  }
  return `trustroots-data-${stamp}.json`;
}

function isExportProfile(value: unknown): value is ExportProfileRecord {
  return typeof value === 'object' && value !== null;
}

function isExportTribe(value: unknown): value is ExportTribe {
  // Stryker disable next-line ConditionalExpression,LogicalOperator: `value !== null` is redundant because memberships without a tribe are filtered out first; a truthy non-object tribe has no _id, slug or label, so treating it as a record gives the same id and fields
  return typeof value === 'object' && value !== null;
}

function circlesFromProfile(profile: unknown): ExportRecord[] {
  const member = isExportProfile(profile) ? profile.member : undefined;
  // Stryker disable next-line LogicalOperator,ArrayDeclaration: `member || member` is the same value, and a placeholder string has no tribe so the filter drops it
  return ((member && member) || [])
    .filter(membership => membership && membership.tribe)
    .map(membership => {
      const tribe = membership.tribe;
      const id = isExportTribe(tribe) ? tribe._id || tribe : tribe;
      const fields = isExportTribe(tribe) ? tribe : undefined;
      return {
        _id: id,
        ...(fields?.slug === undefined ? {} : { slug: fields.slug }),
        ...(fields?.label === undefined ? {} : { label: fields.label }),
        since: membership.since,
      };
    });
}

function invokeMiddleware(
  middleware: ExportMiddleware,
  req: ExportRequest,
  value: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let status: number | undefined;
    function send(this: MiddlewareResponse, body: unknown) {
      const message =
        body && typeof body === 'object' && 'message' in body
          ? body.message
          : undefined;
      reject(
        Object.assign(
          new Error(message === undefined ? undefined : String(message)),
          { status },
        ),
      );
      return this;
    }
    const response: MiddlewareResponse = {
      status(code) {
        // Only deliberate client errors may expose the middleware's message.
        status = code >= 400 && code < 500 ? code : undefined;
        return this;
      },
      send,
      json: send,
    };
    Promise.resolve(
      middleware(
        req,
        response as unknown as ProfileResponse,
        error => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        },
        value,
      ),
    ).catch(reject);
  });
}

service.download = async function (
  services,
  req: ExportRequest,
  res: Response,
): Promise<void> {
  await invokeMiddleware(
    profiles.userByUsername.bind(null, services.readReplyStats),
    req,
    req.user.username,
  );
  const profile = req.profile || {};
  const sections = await Promise.all(
    services.memberData.flatMap(({ export: section }) =>
      section
        ? [
            section
              .read(req.user._id)
              .then(records => [section.section, records] as const),
          ]
        : [],
    ),
  );
  const exportedAt = new Date();
  const body = canonical.buildSignedPayload({
    profile,
    circles: circlesFromProfile(profile),
    ...Object.fromEntries(sections),
  });
  const signature = signing.signPayload(body, {
    username: req.user.username,
  });
  if (!signature) {
    log(
      'warn',
      'Serving an unsigned export because no usable signing key is configured.',
    );
  }
  res
    .type('application/json')
    .attachment(buildExportFilename(req.user.username, exportedAt))
    .send({ ...body, exportedAt: exportedAt.toISOString(), signature });
};
service.buildExportFilename = buildExportFilename;
service.circlesFromProfile = circlesFromProfile;
export default service;
/** @esmNamed */
export { buildExportFilename, circlesFromProfile };
/** @esmNamed */
export const download = service.download;
