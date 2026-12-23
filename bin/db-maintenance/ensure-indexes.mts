#!/usr/bin/env node

/**
 * Ensure DB indices are generated. Note that this is a heavy action for the DB.
 *
 * Usage:
 *
 *  pnpm run ensure-indexes
 *
 * Ensure indexes only for specific Mongoose Model
 *
 *  pnpm run ensure-indexes ModelName
 *
 * Example:
 *  pnpm run ensure-indexes User
 */
import mongooseService from './../../config/lib/mongoose.mts';
import type { Connection } from 'mongoose';
let predefinedModel: string | undefined;
if (process.argv[2]) {
  console.log(
    `Ensuring indexes only for Mongo collection "${process.argv[2]}"`,
  );
  predefinedModel = process.argv[2];
} else {
  console.log('Ensuring indexes for all Mongo collections');
}
mongooseService.connect(async (connection: Connection) => {
  await mongooseService.loadModels();
  const modelNames = connection.modelNames();

  // Validate manually defined model
  if (predefinedModel && !modelNames.includes(predefinedModel)) {
    console.error(
      `"${predefinedModel}" is not a valid model name. Models: ${modelNames.join(
        ', ',
      )}`,
    );
    process.exit(1);
  }
  const modelNamesToIndex = predefinedModel ? [predefinedModel] : modelNames;
  try {
    await mongooseService.ensureIndexes(modelNamesToIndex);
  } catch {
    // The service already logs the failure through the redacting logger.
    process.exitCode = 1;
  } finally {
    mongooseService.disconnect();
  }
});
