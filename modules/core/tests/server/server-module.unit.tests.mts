import { assertRegistersEveryRouteFile } from '../../../../testutils/server/server-module.testutil.mts';
import definition from '../../server/index.mts';

describe('core server module', () => {
  it('registers every route file once, in file order', () => {
    assertRegistersEveryRouteFile(definition);
  });
});
