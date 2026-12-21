import process from 'node:process';
import { contractDiagnostics } from '../../../../testutils/common/contract-diagnostics.mts';

const argument = process.argv[2];
if (argument === undefined) throw new Error('Expected diagnostic arguments');
const errors = contractDiagnostics(
  argument,
  'modules/users/server/services/profile-response.server.service.mts',
);
process.stdout.write(JSON.stringify(errors));
