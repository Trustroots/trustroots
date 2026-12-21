import process from 'node:process';
import { contractDiagnostics } from '../../../../testutils/common/contract-diagnostics.mts';

const argument = process.argv[2];
if (argument === undefined) throw new Error('Expected diagnostic arguments');
const errors = contractDiagnostics(argument);
process.stdout.write(JSON.stringify(errors));
