import assert from 'assert/strict';
import {
  prepareMarkReadResponse,
  prepareMessageForClient,
  prepareNewMessageFields,
  preparePreviewMessageResponse,
  prepareUnreadMessageCount,
} from '../../server/services/messages-payload.server.service.mts';

describe('Message API payload construction', () => {
  const storedFields = { _id: 'message', created: new Date(), read: false };

  it('keeps hosting details out of ordinary messages', () => {
    const fields = prepareNewMessageFields(
      {
        userTo: 'recipient',
        content: 'Hello',
        hostingDescriptionAcknowledged: true,
      },
      'sender',
    );

    assert.ok(!Object.hasOwn(fields, 'hostingDetails'));
    assert.ok(!Object.hasOwn(fields, 'hostingDescriptionAcknowledged'));
    assert.ok(
      !Object.hasOwn(
        prepareMessageForClient({ ...storedFields, ...fields }),
        'hostingDetails',
      ),
    );
  });

  it('persists and projects optional hosting details without internal fields', () => {
    for (const details of [
      { guests: 1 },
      { guests: 2, arrival: '2028-02-29', departure: '2028-03-02' },
    ]) {
      const fields = prepareNewMessageFields(
        { userTo: 'host', content: 'Hello', hostingDetails: details },
        'guest',
      );
      assert.deepEqual(fields.hostingDetails, details);
      const storedMessage = {
        ...storedFields,
        ...fields,
        hostingDetails: { ...details, internal: true },
      };
      const projected = prepareMessageForClient(storedMessage);
      assert.deepEqual(projected.hostingDetails, details);
    }
  });
  it('records only explicit acknowledgements of hosting messages', () => {
    for (const acknowledged of [true, false]) {
      const fields = prepareNewMessageFields(
        {
          userTo: 'host',
          content: 'Hello',
          hostingDetails: { guests: 1 },
          hostingDescriptionAcknowledged: acknowledged,
        },
        'guest',
      );
      const projected = prepareMessageForClient({ ...storedFields, ...fields });
      assert.equal(
        Object.hasOwn(fields, 'hostingDescriptionAcknowledged'),
        acknowledged,
      );
      assert.equal(
        projected.hostingDescriptionAcknowledged,
        acknowledged ? true : undefined,
      );
      assert.equal(
        Object.hasOwn(projected, 'hostingDescriptionAcknowledged'),
        acknowledged,
      );
      assert.equal(
        projected.hostingDescriptionAcknowledged,
        acknowledged || undefined,
      );
    }
  });

  it('preserves count and preview response shapes', () => {
    assert.deepEqual(prepareUnreadMessageCount(3), { unread: 3 });
    assert.deepEqual(prepareUnreadMessageCount(0), { unread: 0 });
    assert.deepEqual(prepareMarkReadResponse(), {});
    assert.deepEqual(preparePreviewMessageResponse('<p>Draft</p>'), {
      content: '<p>Draft</p>',
    });
  });
});
