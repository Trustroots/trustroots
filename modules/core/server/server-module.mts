import type { Express } from 'express';
import type { Types } from 'mongoose';

export type MemberExportSection =
  | 'contacts'
  | 'hostingOffers'
  | 'messages'
  | 'experiences';

export interface RemovedMember {
  _id: Types.ObjectId;
  member: { tribe: Types.ObjectId | string }[];
}

/** A module's part of a member's data export and account removal. */
export interface MemberDataProvider {
  export?: {
    section: MemberExportSection;
    read(userId: Types.ObjectId): Promise<unknown[]>;
  };
  removal?: {
    remove(member: RemovedMember): Promise<void>;
    /** A failure is logged but does not fail self-service account removal. */
    bestEffort?: boolean;
  };
}

export interface ServerModule<Services = object> {
  directory: string;
  /** Registers after every other module, for a catch-all route. */
  catchAll?: boolean;
  memberData?: MemberDataProvider;
  configure?: (app: Express) => Promise<void>;
  registerRoutes: (app: Express, services: Services) => Promise<void>;
}

/**
 * `Services` names what the module's routes need from other modules;
 * `layers/server` provides it, so modules don't import each other.
 */
export function defineServerModule<Services = object>(
  module: ServerModule<Services>,
): ServerModule<Services> {
  return module;
}
