import type { Express } from 'express';

/** `Services`: what the routes need from other modules; `layers/server` provides it. */
export interface ServerModule<Services = object> {
  directory: string;
  configure?: (app: Express) => Promise<void>;
  registerRoutes: (app: Express, services: Services) => Promise<void>;
}
