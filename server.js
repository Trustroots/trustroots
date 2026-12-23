// @ts-check
/**
 * Trustroots
 *
 * App's main entry file
 */

import { validateSessionSecret } from './config/config.mts';
import app from './config/lib/app.mts';

validateSessionSecret();
app.start();
