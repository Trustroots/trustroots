import { assertRegistersEveryRouteFile } from '../../../../testutils/server/server-module.testutil.mts';
import definition from '../../server/index.mts';

describe('support server module', () => {
  it('registers every route file once, in file order', () => {
    assertRegistersEveryRouteFile(definition);
  });
});
