import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { AppProviders } from '@/apps/web/src/AppProviders';
import ProfileEditNetworks from '@/modules/users/client/components/ProfileEditNetworks.component';
import * as usersApi from '@/modules/users/client/api/users.api';
import * as signers from '@/modules/users/client/services/nostr-signers.client';
import type { UserProfile } from '@/modules/users/client/types';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';

const analytics = fakeAnalytics();

vi.mock('@/modules/users/client/api/users.api');
vi.mock('@/modules/users/client/services/nostr-signers.client', () => ({
  buildNip55Uri: vi.fn((method: string, id: string) => `${method}:${id}`),
  buildNostrConnectUri: vi.fn(),
  connectBunkerSigner: vi.fn(),
  connectNostrConnectSigner: vi.fn(),
  DEFAULT_NOSTR_RELAY: 'wss://relay.example.com',
  isSignedNostrEvent: vi.fn(),
  NOSTR_SIGNER_TIMEOUT_MS: 120_000,
  parseNip55Result: vi.fn(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/modules/users/client/components/ProfileEditPage.component', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <section>{children}</section>
  ),
}));

const api = vi.mocked(usersApi);
const adapters = vi.mocked(signers);
const user: UserProfile = {
  _id: 'member-1',
  username: 'fictional-member',
  displayName: 'Fictional Member',
};
const pendingKey = 'trustroots.nostr.pending';

function renderPage() {
  return render(
    <AppProviders
      analyticsTracker={analytics.tracker}
      bootstrapData={{
        env: 'test',
        isNativeMobileApp: false,
        settings: {},
        title: 'Trustroots',
        user,
      }}
    >
      <ProfileEditNetworks user={user} />
    </AppProviders>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState({}, '', '/profile/edit/networks');
  api.update.mockResolvedValue(user);
});

describe('ProfileEditNetworks signer lifecycle', () => {
  it('aborts an in-flight NIP-46 connection when the editor unmounts', async () => {
    let signal: AbortSignal | undefined;
    adapters.connectBunkerSigner.mockImplementation(
      (_uri, _relays, _authorise, operationSignal) => {
        signal = operationSignal;
        return new Promise((_resolve, reject) => {
          operationSignal.addEventListener(
            'abort',
            () => reject(new Error('aborted')),
            { once: true },
          );
        });
      },
    );

    const view = renderPage();
    fireEvent.change(screen.getByLabelText('NIP-46 bunker URI'), {
      target: { value: 'bunker://fictional' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect with NIP-46' }),
    );
    await waitFor(() => expect(signal).toBeDefined());

    view.unmount();

    expect(signal?.aborted).toBe(true);
  });

  it('cancels a bunker connection and keeps the unsaved draft', async () => {
    adapters.connectBunkerSigner.mockImplementation(
      (_uri, _relays, _authorise, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        }),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText('Matrix ID'), {
      target: { value: '@example:example.org' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect with NIP-46' }),
    );
    await waitFor(() =>
      expect(adapters.connectBunkerSigner).toHaveBeenCalled(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel pairing' }));

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Connect with NIP-46' }),
      ).toBeEnabled(),
    );
    expect(screen.getByLabelText('Matrix ID')).toHaveValue(
      '@example:example.org',
    );
    expect(api.update).not.toHaveBeenCalled();
  });

  it.each([
    [new Error('The signer declined pairing.'), 'The signer declined pairing.'],
    [null, 'Could not connect to the NIP-46 signer.'],
  ])('reports a failed NIP-46 connection (%s)', async (error, message) => {
    adapters.connectBunkerSigner.mockRejectedValueOnce(error);
    renderPage();
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect with NIP-46' }),
    );

    expect(await screen.findByText(message)).toBeVisible();
  });

  it('shows a Nostr Connect pairing and only accepts secure signer authorisation URLs', async () => {
    let finishConnection!: (value: signers.NostrSigner) => void;
    const connectedSigner: signers.NostrSigner = {
      getPublicKey: vi.fn().mockResolvedValue('a'.repeat(64)),
      signEvent: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };
    adapters.buildNostrConnectUri.mockReturnValue({
      uri: 'nostrconnect://fixture?relay=wss://relay.example.com&secret=fixture',
      secretKey: new Uint8Array(32).fill(1),
    });
    adapters.connectNostrConnectSigner.mockImplementation(
      (_uri, _secret, authorise) => {
        authorise('http://signer.example.com/approve');
        authorise('https://signer.example.com/approve');
        return new Promise(resolve => {
          finishConnection = resolve;
        });
      },
    );

    renderPage();
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Nostr Connect QR' }),
    );

    const qr = await screen.findByAltText('Remote signer connection QR code');
    expect(qr).toBeVisible();
    expect(qr).toHaveAttribute('width', '240');
    expect(qr).toHaveAttribute('height', '240');
    expect(qr).toHaveAttribute(
      'src',
      expect.stringMatching(/^data:image\/svg\+xml;base64,/),
    );
    expect(screen.getByLabelText('Nostr Connect URI')).toHaveValue(
      'nostrconnect://fixture?relay=wss://relay.example.com&secret=fixture',
    );
    expect(
      screen.getByRole('link', { name: 'Authorise the remote signer' }),
    ).toHaveAttribute('href', 'https://signer.example.com/approve');
    expect(adapters.connectNostrConnectSigner).toHaveBeenCalled();
    finishConnection(connectedSigner);
  });

  it('stops a NIP-46 connection when its timeout expires', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    adapters.connectBunkerSigner.mockImplementation(
      (_uri, _relays, _authorise, operationSignal) => {
        signal = operationSignal;
        return new Promise((_resolve, reject) => {
          operationSignal.addEventListener(
            'abort',
            () => reject(new Error('aborted')),
            { once: true },
          );
        });
      },
    );

    renderPage();
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect with NIP-46' }),
    );
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });

    expect(signal?.aborted).toBe(true);
  });

  it('rejects an Android callback for another member and clears its URL', async () => {
    localStorage.setItem(
      pendingKey,
      JSON.stringify({
        operationId: 'operation-1',
        userId: 'another-member',
        expiresAt: Date.now() + 60_000,
        draft: { nostrNpub: 'npub1fictional' },
        purpose: 'import',
      }),
    );
    window.history.replaceState(
      {},
      '',
      '/profile/edit/networks?nostrOperation=operation-1&nostrResult=fictional',
    );

    renderPage();

    expect(
      await screen.findByText(
        'The Android signer response expired or belongs to another request.',
      ),
    ).toBeVisible();
    expect(window.location.search).toBe('');
    expect(screen.getByLabelText('nostr npub')).toHaveValue('');
    expect(api.update).not.toHaveBeenCalled();
  });

  it('ignores an Android callback when no matching request is pending', async () => {
    window.history.replaceState(
      {},
      '',
      '/profile/edit/networks?nostrOperation=operation-1&nostrResult=fictional',
    );

    renderPage();

    expect(
      await screen.findByText(
        'The Android signer response expired or belongs to another request.',
      ),
    ).toBeVisible();
    expect(window.location.search).toBe('');
    expect(api.update).not.toHaveBeenCalled();
  });

  it('clears a callback URL that has no operation id without processing it', () => {
    window.history.replaceState(
      {},
      '',
      '/profile/edit/networks?nostrResult=untrusted',
    );

    renderPage();

    expect(window.location.search).toBe('');
    expect(api.update).not.toHaveBeenCalled();
  });
});
