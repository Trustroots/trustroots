import type { Express } from 'express';
import type { Connection } from 'mongoose';
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import admin from '../../modules/admin/server/index.mts';
import contacts from '../../modules/contacts/server/index.mts';
import core from '../../modules/core/server/index.mts';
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
import type { ReadDiscoveryOfferLocations } from '../../modules/tribes/server/controllers/tribes.server.controller.mts';
import type { WriteMemberViewAudit } from '../../modules/users/server/config/users.config.server.mts';
import users from '../../modules/users/server/index.mts';

interface ServerModule {
  directory: string;
  models?: boolean;
  config?: boolean;
  routes?: boolean;
}

// Preserve the previous discovery order for model loading and configuration.
const modules: readonly ServerModule[] = [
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

// Core installs the catch-all, so its routes must be registered last.
const routeModules: readonly ServerModule[] = [
  ...modules.filter(module => module !== core),
  core,
];

const patterns = {
  models: 'models/**/*.{cjs,cts,mts}',
  config: 'config/*.mts',
  routes: 'routes/**/*.{cjs,cts,mts}',
};

export function getModuleFiles(kind: keyof typeof patterns): string[] {
  const orderedModules = kind === 'routes' ? routeModules : modules;
  return orderedModules.flatMap(module =>
    module[kind]
      ? globSync(patterns[kind], { cwd: module.directory })
          .sort()
          .map(file => resolve(module.directory, file))
      : [],
  );
}

export async function loadModuleModels() {
  for (const file of getModuleFiles('models')) {
    await import(pathToFileURL(file).href);
  }
}

export async function initModulesConfiguration(app: Express, db?: Connection) {
  for (const file of getModuleFiles('config')) {
    const { default: configure } = await import(pathToFileURL(file).href);
    if (file === resolve(users.directory, 'config/users.config.server.mts')) {
      const { AuditLog } =
        await import('../../modules/core/server/models/audit-log.server.model.mts');
      const writeAudit: WriteMemberViewAudit = (event, expiryId) =>
        expiryId
          ? AuditLog.updateOne(
              { _id: expiryId },
              { $setOnInsert: event },
              { upsert: true },
            ).exec()
          : AuditLog.create(event);
      await configure(app, db, writeAudit);
    } else {
      await configure(app, db);
    }
  }
}

async function loadDiscoveryOfferLocations(): Promise<ReadDiscoveryOfferLocations> {
  const { findDiscoveryOfferLocations } =
    await import('../../modules/offers/server/services/discovery-offers.server.service.mts');
  return findDiscoveryOfferLocations;
}

export async function initModulesServerRoutes(app: Express) {
  const adminRouteFile = resolve(
    admin.directory,
    'routes/admin.server.routes.mts',
  );
  const tribesRouteFile = resolve(
    tribes.directory,
    'routes/tribes.server.routes.mts',
  );
  const offersRouteFile = resolve(
    offers.directory,
    'routes/offers.server.routes.mts',
  );
  const mobileRouteFile = resolve(
    mobile.directory,
    'routes/mobile-authentication.server.routes.cts',
  );
  const contactsRouteFile = resolve(
    contacts.directory,
    'routes/contacts.server.routes.mts',
  );
  const usersRouteFile = resolve(
    users.directory,
    'routes/users.server.routes.mts',
  );
  const userBlockRouteFile = resolve(
    users.directory,
    'routes/users-block.server.routes.mts',
  );
  const userAccountAdapter = new URL('./user-account.mts', import.meta.url)
    .href;
  const userMessagingAdapter = new URL('./user-messaging.mts', import.meta.url)
    .href;
  const coreUserAdapter = new URL('./core-user.mts', import.meta.url).href;
  const coreRouteFile = resolve(
    core.directory,
    'routes/core.server.routes.mts',
  );

  for (const file of getModuleFiles('routes')) {
    const { default: register } = await import(pathToFileURL(file).href);
    if (file === contactsRouteFile) {
      const { effectiveMetInRealLifeForPairs } =
        await import('../../modules/messages/server/services/met-in-real-life.server.service.mts');
      register(app, effectiveMetInRealLifeForPairs);
    } else if (file === offersRouteFile || file === mobileRouteFile) {
      const { findSearchConnectionIds } =
        await import('../../modules/experiences/server/services/search-connections.server.service.mts');
      if (file === mobileRouteFile) {
        const { userMessaging } = await import(userMessagingAdapter);
        const { userAccountServices, removePendingContacts } = await import(
          userAccountAdapter
        );
        register(app, {
          findOfferConnections: findSearchConnectionIds,
          readReplyStats: userMessaging.readReplyStats,
          readDiscoveryOfferLocations: await loadDiscoveryOfferLocations(),
          findSearchConnectionIds: userAccountServices.findSearchConnectionIds,
          removePendingContacts,
        });
      } else {
        register(app, findSearchConnectionIds);
      }
    } else if (file === usersRouteFile || file === userBlockRouteFile) {
      const { userAccountServices, removePendingContacts } = await import(
        userAccountAdapter
      );
      register(
        app,
        file === userBlockRouteFile
          ? removePendingContacts
          : userAccountServices,
      );
    } else if (file === tribesRouteFile) {
      register(app, await loadDiscoveryOfferLocations());
    } else if (file === coreRouteFile) {
      const { coreUserServices } = await import(coreUserAdapter);
      register(app, coreUserServices);
    } else if (file === adminRouteFile) {
      const { userAccountServices } = await import(userAccountAdapter);
      const { coreUserServices } = await import(coreUserAdapter);
      register(
        app,
        userAccountServices,
        coreUserServices.findPublicNip05Usernames,
      );
    } else {
      register(app);
    }
  }
}
