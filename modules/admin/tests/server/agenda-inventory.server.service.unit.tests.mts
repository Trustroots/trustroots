import { expect, vi } from 'vitest';
import assert from 'node:assert/strict';
import { readSavedAgendaInventory } from '../../server/services/agenda-inventory.server.service.mts';
describe('Saved Agenda inventory', () => {
  it('reads the latest snapshot with a bounded query and returns its public fields', async () => {
    const snapshot = { jobs: [], jobsCapturedAt: '2025-03-30T12:00:00.000Z' };
    const findOne = vi.fn().mockResolvedValue({ _id: 'latest', ...snapshot });
    const collection = vi.fn().mockReturnValue({ findOne });

    assert.deepEqual(
      await readSavedAgendaInventory({ collection } as never),
      snapshot,
    );
    expect(collection).toHaveBeenCalledExactlyOnceWith('agendaInventory');
    expect(findOne).toHaveBeenCalledExactlyOnceWith(
      { _id: 'latest' },
      { timeoutMS: 5_000 },
    );
  });

  it('returns null when there is no saved snapshot', async () => {
    const findOne = vi.fn().mockResolvedValue(null);
    const collection = vi.fn().mockReturnValue({ findOne });

    assert.equal(await readSavedAgendaInventory({ collection } as never), null);
  });
});
