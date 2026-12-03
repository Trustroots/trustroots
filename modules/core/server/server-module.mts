import type { Express } from 'express';

export interface ServerModule<Services = object> {
  directory: string;
  /** Registers after every other module, for a catch-all route. */
  catchAll?: boolean;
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
