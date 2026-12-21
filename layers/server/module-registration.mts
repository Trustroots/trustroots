import type { Express } from 'express';
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import admin from '../../modules/admin/server/index.mts';
import contacts from '../../modules/contacts/server/index.mts';
import core from '../../modules/core/server/index.mts';
import type {
  MemberDataProvider,
  ServerModule,
} from '../../modules/core/server/server-module.mts';
import experiences from '../../modules/experiences/server/index.mts';
import messages from '../../modules/messages/server/index.mts';
import mobile from '../../modules/mobile/server/index.mts';
import offers from '../../modules/offers/server/index.mts';
import pages from '../../modules/pages/server/index.mts';
import referencesThread from '../../modules/references-thread/server/index.mts';
import sparkpost from '../../modules/sparkpost/server/index.mts';
import statistics from '../../modules/statistics/server/index.mts';
import support from '../../modules/support/server/index.mts';
import tribes from '../../modules/tribes/server/index.mts';
import users from '../../modules/users/server/index.mts';
import type { services } from './member-services.mts';

export const modules: readonly ServerModule<
  typeof services & { memberData: readonly MemberDataProvider[] }
>[] = [
  admin,
  contacts,
  core,
  experiences,
  messages,
  mobile,
  offers,
  pages,
  referencesThread,
  sparkpost,
  statistics,
  support,
  tribes,
  users,
];

export const memberData = modules.flatMap(({ memberData }) =>
  memberData ? [memberData] : [],
);

export const routeModules = [
  ...modules.filter(module => !module.catchAll),
  ...modules.filter(module => module.catchAll),
];

export function getModelFiles(): string[] {
  return modules.flatMap(({ directory }) =>
    globSync('models/**/*.{cjs,cts,mts}', { cwd: directory })
      .sort()
      .map(file => resolve(directory, file)),
  );
}

export async function loadModuleModels() {
  for (const file of getModelFiles()) {
    await import(pathToFileURL(file).href);
  }
}

export async function initModulesConfiguration(app: Express) {
  for (const module of modules) {
    await module.configure?.(app);
  }
}

// Routes load after models: their controllers look models up at import time.
export async function initModulesServerRoutes(app: Express) {
  const { services } = await import('./member-services.mts');
  for (const module of routeModules) {
    await module.registerRoutes(app, { ...services, memberData });
  }
}
