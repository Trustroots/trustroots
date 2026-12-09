import { Input } from '@trustroots/ui/Input';
import { Select } from '@trustroots/ui/Select';
import { Textarea } from '@trustroots/ui/Textarea';
import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@trustroots/ui/Button';
import { useTranslation } from 'react-i18next';
import { nip19 } from 'nostr-tools';

import ProfileEditPage from './ProfileEditPage.component';
import CouchsurfingProfileAction from './CouchsurfingProfileAction';
import {
  nostrChallenge,
  removeSocialAccount,
  update,
  type UserUpdate,
} from '../api/users.api';
import {
  hasBrowserNostrSigner,
  NostrSigningError,
  signNostrProof,
  withConnectedNostr,
  type NostrEventSigner,
} from '../services/nostr-proof.client';
import { publishNostrProfile } from '../services/nostr-profile.client';
import {
  clearAndroidRequest,
  isAndroidRequestValid,
  readAndroidRequest,
  saveAndroidRequest,
  updateAndroidRequestDraft,
  type AndroidRequest,
} from '../services/nostr-pending-request.client';
import {
  buildNip55Uri,
  buildNostrConnectUri,
  connectBunkerSigner,
  connectNostrConnectSigner,
  DEFAULT_NOSTR_RELAY,
  isSignedNostrEvent,
  NOSTR_SIGNER_TIMEOUT_MS,
  parseNip55Result,
  type NostrSigner,
} from '../services/nostr-signers.client';
import { saveFailureReason, useAnalytics } from '@trustroots/analytics/client';
import { useAuth } from '@trustroots/core/auth';
import type { UserProfile } from '../types';
import { normaliseMastodonProfileUrl } from '../../shared/mastodon-profile.ts';
import {
  matrixProfileLink,
  normaliseMatrixUserId,
  normaliseSignalUsername,
} from '../../shared/profile-contacts.ts';
import { readApiError } from '../utils/api-error';
import {
  couchsurfingProfileLink,
  hitchwikiMapsProfileLink,
  hitchwikiProfileLink,
  warmshowersProfileLink,
} from '../utils/networks';

declare global {
  interface Window {
    nostr?: {
      getPublicKey?: () => Promise<string>;
      signEvent?: (
        event: Record<string, unknown>,
      ) => Promise<Record<string, unknown>>;
    };
  }
}

const LEGACY_SOCIAL_PROVIDERS = ['facebook', 'github', 'twitter'] as const;
const NPUB_PATTERN = /^(|npub1[ac-hj-np-z02-9]+)$/i;
function normalizeNpub(npub?: string) {
  return (npub || '').trim().toLowerCase();
}

function withoutNip55Callback(uri: string) {
  const request = new URL(uri);
  request.searchParams.delete('callbackUrl');
  return request.toString();
}

export default function ProfileEditNetworks({ user }: { user: UserProfile }) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const { setUser } = useAuth();
  const { track } = useAnalytics();
  const [draftUser, setDraftUser] = useState({ ...user });
  const [hasChanges, setHasChanges] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [publicationMessage, setPublicationMessage] = useState('');
  const [savedNpub, setSavedNpub] = useState(normalizeNpub(user.nostrNpub));
  const [browserSignerAvailable, setBrowserSignerAvailable] = useState(
    hasBrowserNostrSigner,
  );
  const [pairing, setPairing] = useState<{ uri: string; qr: string }>();
  const [signingMethod, setSigningMethod] = useState<
    'browser' | 'bunker' | 'external' | 'nip55' | 'connected'
  >('browser');
  const [bunkerUri, setBunkerUri] = useState('');
  const [challengeJson, setChallengeJson] = useState('');
  const [signedJson, setSignedJson] = useState('');
  const [authUrl, setAuthUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggestedNpub, setSuggestedNpub] = useState('');
  const [androidHandoff, setAndroidHandoff] = useState<{
    uri: string;
    operationId: string;
  }>();
  const [remotePairing, setRemotePairing] = useState(false);
  const remoteSigner = useRef<NostrSigner | undefined>(undefined);
  const operation = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      operation.current?.abort();
      void remoteSigner.current?.close();
    },
    [],
  );

  useEffect(() => {
    const detectSigner = () =>
      setBrowserSignerAvailable(hasBrowserNostrSigner());
    window.addEventListener('focus', detectSigner);
    detectSigner();
    return () => window.removeEventListener('focus', detectSigner);
  }, []);

  const mastodonProfileUrl = normaliseMastodonProfileUrl(
    draftUser.mastodonProfileUrl ?? '',
  );
  const matrixUserId = normaliseMatrixUserId(draftUser.matrixUserId ?? '');

  function updateDraft(changes: Partial<UserProfile>) {
    if ('nostrNpub' in changes) {
      setChallengeJson('');
      setSignedJson('');
    }
    const next = { ...draftUser, ...changes };
    setDraftUser(next);
    const operationId = androidHandoff?.operationId;
    const pending = operationId ? readAndroidRequest() : null;
    if (operationId && isAndroidRequestValid(pending, user._id, operationId)) {
      if (
        pending.purpose === 'sign' &&
        'nostrNpub' in changes &&
        normalizeNpub(changes.nostrNpub) !==
          normalizeNpub(pending.draft.nostrNpub)
      ) {
        cancelAndroidRequest(pending.operationId);
      } else {
        updateAndroidRequestDraft(pending.operationId, {
          ...networkFieldsFrom(next),
          nostrNpub: normalizeNpub(next.nostrNpub),
        });
      }
    }
    setHasChanges(true);
  }

  function networkFieldsFrom(source: UserProfile): UserUpdate {
    return {
      extSitesCouchers: source.extSitesCouchers,
      extSitesBW: source.extSitesBW,
      extSitesCS: source.extSitesCS,
      extSitesWS: source.extSitesWS,
      extSitesServas: source.extSitesServas,
      extSitesHitchwikiMaps: source.extSitesHitchwikiMaps,
      extSitesHitchwiki: source.extSitesHitchwiki,
      mastodonProfileUrl: source.mastodonProfileUrl,
      matrixUserId: source.matrixUserId,
      signalUsername: source.signalUsername,
    };
  }

  function connectRemote(pair: boolean) {
    return runNetworkOperation(
      async signal => {
        setRemotePairing(true);
        setStatusMessage('');
        const timeout = new AbortController();
        const timer = window.setTimeout(
          () => timeout.abort(),
          NOSTR_SIGNER_TIMEOUT_MS,
        );
        const pairingSignal = AbortSignal.any([signal, timeout.signal]);
        let signer: NostrSigner | undefined;
        try {
          await remoteSigner.current?.close();
          remoteSigner.current = undefined;
          const authorise = (url: string) => {
            if (new URL(url).protocol === 'https:') setAuthUrl(url);
          };
          if (pair) {
            const { uri, secretKey } = buildNostrConnectUri([
              DEFAULT_NOSTR_RELAY,
            ]);
            const qr = await (
              await import('qrcode')
            ).default.toDataURL(uri, { width: 240 });
            pairingSignal.throwIfAborted();
            setPairing({ uri, qr });
            signer = await connectNostrConnectSigner(
              uri,
              secretKey,
              authorise,
              pairingSignal,
            );
          } else {
            signer = await connectBunkerSigner(
              bunkerUri,
              [],
              authorise,
              pairingSignal,
            );
          }
          const pubkey = await signer.getPublicKey();
          pairingSignal.throwIfAborted();
          setSuggestedNpub(nip19.npubEncode(pubkey));
          remoteSigner.current = signer;
          setSigningMethod('connected');
        } catch (error) {
          await signer?.close();
          throw error;
        } finally {
          window.clearTimeout(timer);
          setRemotePairing(false);
        }
      },
      error => {
        setStatusMessage(
          t(
            error instanceof Error
              ? error.message
              : 'Could not connect to the NIP-46 signer.',
          ),
        );
      },
    );
  }

  async function startAndroidRequest(
    purpose: AndroidRequest['purpose'],
    npub = normalizeNpub(draftUser.nostrNpub),
  ) {
    setStatusMessage('');
    try {
      const operationId = crypto.randomUUID();
      const pending: AndroidRequest = {
        operationId,
        userId: user._id,
        expiresAt: Date.now() + NOSTR_SIGNER_TIMEOUT_MS,
        draft: { ...networkFieldsFrom(draftUser), nostrNpub: npub },
        purpose,
      };
      let uri: string;
      if (purpose === 'sign') {
        setBusy(true);
        const decoded = nip19.decode(npub);
        if (decoded.type !== 'npub')
          throw new NostrSigningError('Please provide a valid npub.');
        uri = buildNip55Uri(
          'sign_event',
          operationId,
          await nostrChallenge(npub),
          decoded.data,
        );
      } else {
        uri = buildNip55Uri('get_public_key', operationId);
      }
      saveAndroidRequest(pending);
      setAndroidHandoff({ uri, operationId });
    } catch (error) {
      setStatusMessage(
        readApiError(error).message ||
          t('Could not import the Android signer result.'),
      );
    } finally {
      setBusy(false);
    }
  }

  function cancelAndroidRequest(operationId: string) {
    clearAndroidRequest(operationId);
    setAndroidHandoff(undefined);
  }

  async function receiveAndroidResult(value: string, operationId: string) {
    try {
      const pending = readAndroidRequest();
      if (!isAndroidRequestValid(pending, user._id, operationId)) {
        throw new NostrSigningError(
          'The Android signer response expired or belongs to another request.',
        );
      }
      cancelAndroidRequest(pending.operationId);
      // The persisted request draft includes edits made in the originating tab.
      const resultDraft = { ...draftUser, ...pending.draft };
      setDraftUser(resultDraft);
      setHasChanges(true);
      const result = parseNip55Result(value);
      if (pending.purpose === 'sign') {
        if (!isSignedNostrEvent(result))
          throw new NostrSigningError(
            'The Android signer did not return a signed event.',
          );
        await saveNetworks(
          async (_signal, save) =>
            save({ npub: pending.draft.nostrNpub!, proof: result }),
          networkFieldsFrom(resultDraft),
        );
        return;
      }
      const key =
        result && typeof result === 'object' && 'pubkey' in result
          ? result.pubkey
          : result;
      if (typeof key !== 'string')
        throw new NostrSigningError(
          'The Android signer returned an invalid public key.',
        );
      const npub = /^[a-f0-9]{64}$/i.test(key)
        ? nip19.npubEncode(key.toLowerCase())
        : key;
      if (nip19.decode(npub).type !== 'npub')
        throw new NostrSigningError(
          'The Android signer returned an invalid public key.',
        );
      setSuggestedNpub(npub);
      setSigningMethod('nip55');
    } catch (error) {
      setStatusMessage(
        t(
          error instanceof NostrSigningError
            ? error.message
            : 'Could not import the Android signer result.',
        ),
      );
    }
  }

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('nostrResult');
    const operationId = url.searchParams.get('nostrOperation');
    if (result === null && operationId === null) return;
    url.searchParams.delete('nostrResult');
    url.searchParams.delete('nostrOperation');
    window.history.replaceState(window.history.state, '', url);
    if (result !== null && operationId)
      void receiveAndroidResult(result, operationId);
    // The callback is consumed once when the editor mounts for this member.
  }, [user._id]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const npub = normalizeNpub(draftUser.nostrNpub);
    if (!NPUB_PATTERN.test(npub)) {
      setStatusMessage(
        t(
          'Invalid nostr key. Please provide your npub (public key) starting with "npub". Never use your nsec (secret key).',
        ),
      );
      return;
    }

    if (npub && npub !== savedNpub && signingMethod === 'nip55') {
      await startAndroidRequest('sign', npub);
      return;
    }
    await saveNetworks(async (signal, save) => {
      let proof: unknown;
      if (npub && npub !== savedNpub) {
        if (signingMethod === 'external') {
          try {
            proof = JSON.parse(signedJson);
          } catch {
            throw new NostrSigningError(
              'Paste the signed event JSON from your signing tool.',
            );
          }
        } else if (signingMethod === 'connected') {
          const signer = remoteSigner.current;
          const decoded = nip19.decode(npub);
          if (
            !signer ||
            decoded.type !== 'npub' ||
            (await signer.getPublicKey()) !== decoded.data
          ) {
            throw new NostrSigningError(
              'The signer public key does not match this npub.',
            );
          }
          const challenge = await nostrChallenge(npub);
          signal.throwIfAborted();
          proof = await signer.signEvent(challenge);
        } else {
          const event = await nostrChallenge(npub);
          signal.throwIfAborted();
          await signNostrProof(
            event,
            npub,
            // Android signing returns above when the key has changed.
            signingMethod as 'browser' | 'bunker',
            bunkerUri,
            setAuthUrl,
            signal,
            save,
          );
          return;
        }
      }
      await save({ npub, proof });
    });
  }

  async function saveNetworks(
    getProof: (
      signal: AbortSignal,
      save: (
        link: { npub: string; proof: unknown },
        sign?: NostrEventSigner,
      ) => Promise<void>,
    ) => Promise<unknown>,
    networks: UserUpdate = networkFieldsFrom(draftUser),
  ) {
    const mastodon = normaliseMastodonProfileUrl(
      networks.mastodonProfileUrl ?? '',
    );
    const matrix = normaliseMatrixUserId(networks.matrixUserId ?? '');
    const signalName = normaliseSignalUsername(networks.signalUsername ?? '');
    if (mastodon === undefined) {
      setStatusMessage(
        t(
          'Enter a Mastodon profile URL like https://social.example.org/@username.',
        ),
      );
      return;
    }

    if (matrix === undefined) {
      setStatusMessage(t('Enter a Matrix ID like @alice:example.org.'));
      return;
    }
    if (signalName === undefined) {
      setStatusMessage(t('Enter a Signal username like alice.42.'));
      return;
    }

    setStatusMessage('');
    let didSave = false;
    await runNetworkOperation(
      signal =>
        getProof(signal, async ({ npub, proof }, sign) => {
          signal.throwIfAborted();
          const savedUser = await update({
            ...networks,
            mastodonProfileUrl:
              networks.mastodonProfileUrl === user.mastodonProfileUrl
                ? undefined
                : mastodon,
            matrixUserId:
              networks.matrixUserId === user.matrixUserId ? undefined : matrix,
            signalUsername:
              networks.signalUsername === user.signalUsername
                ? undefined
                : signalName,
            nostrNpub: npub,
            ...(proof === undefined ? {} : { nostrProof: proof }),
          });
          setUser(current => ({ ...current, ...savedUser }));
          setDraftUser({ ...savedUser });
          setSavedNpub(normalizeNpub(savedUser.nostrNpub));
          setHasChanges(false);
          setStatusMessage(t('Hospitality networks updated.'));
          track('profile_section_saved', { section: 'networks' });
          didSave = true;
          if (remoteSigner.current) {
            void remoteSigner.current.close();
            remoteSigner.current = undefined;
            setSigningMethod('browser');
          }
          if (
            sign &&
            savedUser.nostrNpub &&
            savedUser.nostrNpub !== savedNpub
          ) {
            await publishAddress(
              savedUser.username,
              savedUser.nostrNpub,
              sign,
              signal,
            );
          }
        }),
      error => {
        if (didSave) {
          showPublicationError();
          return;
        }
        track('profile_save_failed', {
          section: 'networks',
          reason: saveFailureReason(error),
        });
        const { message } = readApiError(error);
        setStatusMessage(
          message ||
            (error instanceof NostrSigningError
              ? t(error.message)
              : t('Something went wrong. Please try again!')),
        );
      },
    );
  }

  async function runNetworkOperation(
    work: (signal: AbortSignal) => Promise<unknown>,
    onError: (error: unknown) => void,
  ) {
    if (operation.current) return;
    setPublicationMessage('');
    setAuthUrl('');
    setBusy(true);
    const controller = new AbortController();
    operation.current = controller;
    try {
      await work(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) onError(error);
    } finally {
      controller.abort();
      operation.current = null;
      setBusy(false);
      setAuthUrl('');
      setPairing(undefined);
    }
  }

  function showPublicationError() {
    setPublicationMessage(
      t('Could not publish your Nostr address. You can try again.'),
    );
  }

  async function publishAddress(
    username: string,
    npub: string,
    sign: NostrEventSigner,
    signal: AbortSignal,
  ) {
    const result = await publishNostrProfile(
      { username, nostrNpub: npub },
      sign,
      signal,
    );
    setPublicationMessage(
      result === 'published'
        ? t('Your Trustroots Nostr address is published.')
        : t(
            'Your Trustroots Nostr address is unavailable in the public lookup.',
          ),
    );
  }

  function publishSavedAddress() {
    return runNetworkOperation(
      signal =>
        withConnectedNostr(
          browserSignerAvailable ? 'browser' : 'pair',
          setPairing,
          setAuthUrl,
          signal,
          async (npub, sign) => {
            if (npub !== savedNpub) {
              setPublicationMessage(
                t('The signer public key does not match this npub.'),
              );
              return;
            }
            await publishAddress(draftUser.username, savedNpub, sign, signal);
          },
        ),
      showPublicationError,
    );
  }

  async function prepareExternalChallenge() {
    setBusy(true);
    setSignedJson('');
    setStatusMessage('');
    try {
      setChallengeJson(
        JSON.stringify(
          await nostrChallenge(normalizeNpub(draftUser.nostrNpub)),
          null,
          2,
        ),
      );
    } catch (error) {
      setStatusMessage(
        readApiError(error).message ||
          t('Something went wrong. Please try again!'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveSocialAccount(provider: string) {
    try {
      const savedUser = await removeSocialAccount(provider);
      setUser(current => ({ ...current, ...savedUser }));
      setDraftUser({ ...savedUser });
      setStatusMessage(
        t('Successfully deleted the {{provider}} connection.', { provider }),
      );
    } catch (error: unknown) {
      const { message } = readApiError(error);
      setStatusMessage(
        message ||
          t(
            'Something went wrong. Try again or contact us to delete this connection.',
          ),
      );
    }
  }

  function suggestBrowserKey() {
    return runNetworkOperation(
      signal =>
        withConnectedNostr(
          'browser',
          setPairing,
          setAuthUrl,
          signal,
          async npub => {
            setSuggestedNpub(npub);
            setSigningMethod('browser');
          },
        ),
      error => {
        setStatusMessage(
          t(
            error instanceof Error
              ? error.message
              : 'Could not connect to the Nostr signer.',
          ),
        );
      },
    );
  }

  const legacyAccounts = LEGACY_SOCIAL_PROVIDERS.filter(
    provider => draftUser.additionalProvidersData?.[provider],
  );
  const hasSavedCouchsurfingHandle = Boolean(user.extSitesCS?.trim());

  return (
    <ProfileEditPage user={user}>
      <form onSubmit={handleSubmit} autoComplete="off">
        {pairing && (
          <div className="panel panel-default">
            <div className="panel-body">
              <p>
                {t(
                  'Scan this QR code with your Nostr signer and approve the connection.',
                )}
              </p>
              <img
                src={pairing.qr}
                width={240}
                height={240}
                alt={t('Remote signer connection QR code')}
              />
              <p>
                <a href={pairing.uri}>{t('Open signer app')}</a>
              </p>
              {remotePairing && (
                <Input
                  aria-label={t('Nostr Connect URI')}
                  value={pairing.uri}
                  readOnly
                />
              )}
            </div>
          </div>
        )}
        {(remotePairing || pairing) && (
          <Button type="button" onClick={() => operation.current?.abort()}>
            {t('Cancel pairing')}
          </Button>
        )}
        <fieldset disabled={busy}>
          <div className="panel panel-default">
            <div className="panel-heading">{t('Elsewhere')}</div>
            <div className="panel-body">
              <section
                className="profile-network-editor-section"
                aria-labelledby="edit-nostr"
              >
                <h4 id="edit-nostr">Nostr</h4>
                {browserSignerAvailable && (
                  <p>
                    <Button
                      type="button"
                      intent="primary"
                      onClick={suggestBrowserKey}
                    >
                      {t('Link with browser signer')}
                    </Button>
                  </p>
                )}
                <p className="help-block">
                  {t(
                    'Link a signer to publish your public Trustroots Nostr address to the Trustroots relay.',
                  )}
                </p>
                {savedNpub &&
                  normalizeNpub(draftUser.nostrNpub) === savedNpub && (
                    <p>
                      <Button type="button" onClick={publishSavedAddress}>
                        {t('Publish Nostr address')}
                      </Button>
                    </p>
                  )}
                {publicationMessage && (
                  <p className="help-block" role="status">
                    {publicationMessage}
                  </p>
                )}
                <div className="form-group">
                  <label htmlFor="nostrRemoteBunker">
                    {t('NIP-46 bunker URI')}
                  </label>
                  <Input
                    id="nostrRemoteBunker"
                    type="password"
                    value={bunkerUri}
                    onChange={event => setBunkerUri(event.target.value)}
                  />
                  <Button
                    type="button"
                    onClick={() => void connectRemote(false)}
                  >
                    {t('Connect with NIP-46')}
                  </Button>{' '}
                  <Button
                    type="button"
                    onClick={() => void connectRemote(true)}
                  >
                    {t('Show Nostr Connect QR')}
                  </Button>{' '}
                  <Button
                    type="button"
                    onClick={() => void startAndroidRequest('import')}
                  >
                    {t('Use Android signer')}
                  </Button>
                </div>
                {androidHandoff && (
                  <div className="form-group">
                    <a href={androidHandoff.uri}>
                      {t('Open in Android signer (return here automatically)')}
                    </a>{' '}
                    <a href={withoutNip55Callback(androidHandoff.uri)}>
                      {t('Open in Android signer (clipboard handoff)')}
                    </a>
                    <p>
                      {t(
                        'After approving, return here and import the result from the clipboard.',
                      )}
                    </p>
                    <Button
                      type="button"
                      onClick={async () => {
                        try {
                          await receiveAndroidResult(
                            await navigator.clipboard.readText(),
                            androidHandoff.operationId,
                          );
                        } catch {
                          setStatusMessage(
                            t('Could not import the Android signer result.'),
                          );
                        }
                      }}
                    >
                      {t('Import NIP-55 result from clipboard')}
                    </Button>{' '}
                    <Button
                      type="button"
                      onClick={() =>
                        cancelAndroidRequest(androidHandoff.operationId)
                      }
                    >
                      {t('Cancel Android signer request')}
                    </Button>
                  </div>
                )}
                {suggestedNpub && (
                  <p className="nostr-signer-suggestion">
                    {t('Signer suggests')} <code>{suggestedNpub}</code>{' '}
                    <Button
                      type="button"
                      onClick={() => {
                        updateDraft({ nostrNpub: suggestedNpub });
                        setSuggestedNpub('');
                      }}
                    >
                      {t('Use this npub')}
                    </Button>
                  </p>
                )}
                <div className="form-group">
                  <label htmlFor="nostrNpub">npub</label>
                  <div className="profile-network-field-controls">
                    <Input
                      id="nostrNpub"
                      type="text"
                      value={draftUser.nostrNpub || ''}
                      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                        updateDraft({ nostrNpub: event.target.value })
                      }
                      placeholder="npub"
                      aria-label={t('nostr npub')}
                    />
                  </div>
                  {normalizeNpub(draftUser.nostrNpub) &&
                    normalizeNpub(draftUser.nostrNpub) !== savedNpub && (
                      <div className="nostr-ownership-proof">
                        <p className="help-block">
                          {t(
                            'Prove ownership by signing a fresh challenge. Never enter your secret key. The proof is not published.',
                          )}
                        </p>
                        <label htmlFor="nostrSigningMethod">
                          {t('Signing method')}
                        </label>
                        <Select
                          id="nostrSigningMethod"
                          value={signingMethod}
                          onChange={event =>
                            setSigningMethod(
                              event.target.value as typeof signingMethod,
                            )
                          }
                        >
                          <option value="browser">
                            {t('Browser signer (NIP-07)')}
                          </option>
                          <option value="bunker">
                            {t('Remote signer (NIP-46)')}
                          </option>
                          <option value="external">
                            {t('Sign with another tool')}
                          </option>
                          <option value="nip55">
                            {t('Android signer (NIP-55)')}
                          </option>
                          {remoteSigner.current && (
                            <option value="connected">
                              {t('Connected NIP-46 signer')}
                            </option>
                          )}
                        </Select>
                        {signingMethod === 'bunker' && (
                          <>
                            <label htmlFor="nostrBunker">
                              {t('Bunker URI')}
                            </label>
                            <Input
                              id="nostrBunker"
                              type="password"
                              autoComplete="off"
                              value={bunkerUri}
                              onChange={event =>
                                setBunkerUri(event.target.value)
                              }
                              placeholder="bunker://"
                            />
                          </>
                        )}
                        {signingMethod === 'external' && (
                          <>
                            <Button
                              type="button"
                              onClick={prepareExternalChallenge}
                            >
                              {t('Create signing challenge')}
                            </Button>
                            {challengeJson && (
                              <>
                                <label htmlFor="nostrChallenge">
                                  {t('Challenge to sign')}
                                </label>
                                <Textarea
                                  id="nostrChallenge"
                                  fieldSize="md"
                                  readOnly
                                  value={challengeJson}
                                  rows={8}
                                />
                                <label htmlFor="nostrSignedEvent">
                                  {t('Signed event JSON')}
                                </label>
                                <Textarea
                                  id="nostrSignedEvent"
                                  fieldSize="md"
                                  value={signedJson}
                                  onChange={event =>
                                    setSignedJson(event.target.value)
                                  }
                                  rows={5}
                                />
                              </>
                            )}
                          </>
                        )}
                      </div>
                    )}
                </div>
              </section>

              <section
                className="profile-network-editor-section"
                aria-labelledby="edit-social-messaging"
              >
                <h4 id="edit-social-messaging">{t('Social and messaging')}</h4>
                <div className="form-group">
                  <label htmlFor="mastodonProfileUrl">
                    {t('Mastodon profile URL')}
                  </label>
                  <div className="profile-network-field-controls">
                    <Input
                      id="mastodonProfileUrl"
                      type="text"
                      inputMode="url"
                      placeholder="https://social.example.org/@username"
                      value={draftUser.mastodonProfileUrl ?? ''}
                      onChange={event =>
                        updateDraft({ mastodonProfileUrl: event.target.value })
                      }
                    />
                    {mastodonProfileUrl && (
                      <Button
                        intent="primary"
                        aria-label={t('Test Mastodon profile')}
                        render={
                          <a
                            href={mastodonProfileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                      >
                        <small>{t('Test')}</small>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="matrixUserId">{t('Matrix ID')}</label>
                  <div className="profile-network-field-controls">
                    <Input
                      id="matrixUserId"
                      type="text"
                      placeholder="@alice:example.org"
                      value={draftUser.matrixUserId ?? ''}
                      onChange={event =>
                        updateDraft({ matrixUserId: event.target.value })
                      }
                    />
                    {matrixUserId && (
                      <Button
                        intent="primary"
                        aria-label={t('Test Matrix profile')}
                        render={
                          <a
                            href={matrixProfileLink(matrixUserId)}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                      >
                        <small>{t('Test')}</small>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="signalUsername">{t('Signal username')}</label>
                  <div className="profile-network-field-controls">
                    <Input
                      id="signalUsername"
                      type="text"
                      placeholder="alice.42"
                      value={draftUser.signalUsername ?? ''}
                      onChange={event =>
                        updateDraft({ signalUsername: event.target.value })
                      }
                    />
                  </div>
                </div>
              </section>

              <section
                className="profile-network-editor-section"
                aria-labelledby="edit-hospitality-networks"
              >
                <h4 id="edit-hospitality-networks">
                  {t('Travel and hospitality')}
                </h4>
                {(
                  [
                    {
                      id: 'extSitesCouchers',
                      label: 'couchers.org/user/',
                      field: 'extSitesCouchers',
                      testUrl: (value: string) =>
                        `https://couchers.org/user/${value}`,
                    },
                    {
                      id: 'extSitesBW',
                      label: 'bewelcome.org/members/',
                      field: 'extSitesBW',
                      testUrl: (value: string) =>
                        `https://www.bewelcome.org/members/${value}`,
                    },
                    {
                      id: 'extSitesCS',
                      label: 'couchsurfing.com/people/',
                      field: 'extSitesCS',
                      testUrl: couchsurfingProfileLink,
                    },
                    {
                      id: 'extSitesServas',
                      label: 'servas.org/',
                      field: 'extSitesServas',
                      testUrl: (value: string) => `https://servas.org/${value}`,
                    },
                    {
                      id: 'extSitesHitchwiki',
                      label: 'hitchwiki.org/en/User:',
                      field: 'extSitesHitchwiki',
                      testUrl: hitchwikiProfileLink,
                    },
                    {
                      id: 'extSitesHitchwikiMaps',
                      label: 'maps.hitchwiki.org/account/',
                      field: 'extSitesHitchwikiMaps',
                      testUrl: hitchwikiMapsProfileLink,
                    },
                    {
                      id: 'extSitesWS',
                      label: 'app.warmshowers.org/profiles/',
                      field: 'extSitesWS',
                      testUrl: warmshowersProfileLink,
                    },
                  ] as Array<{
                    id: string;
                    label: string;
                    field:
                      | 'extSitesCouchers'
                      | 'extSitesBW'
                      | 'extSitesCS'
                      | 'extSitesWS'
                      | 'extSitesServas'
                      | 'extSitesHitchwiki'
                      | 'extSitesHitchwikiMaps';
                    testUrl: (value: string) => string;
                  }>
                ).map(field => {
                  const fieldValue = draftUser[field.field] as
                    | string
                    | undefined;
                  return (
                    <div className="form-group" key={field.id}>
                      <label htmlFor={field.id}>{field.label}</label>
                      <div className="profile-network-field-controls">
                        <Input
                          id={field.id}
                          type="text"
                          value={fieldValue || ''}
                          onChange={(
                            event: React.ChangeEvent<HTMLInputElement>,
                          ) =>
                            updateDraft({ [field.field]: event.target.value })
                          }
                        />
                        {fieldValue && field.field !== 'extSitesCS' && (
                          <Button
                            intent="primary"
                            render={
                              <a
                                href={field.testUrl(fieldValue)}
                                target="_blank"
                                rel="noopener noreferrer"
                              />
                            }
                          >
                            <small>{t('Test')}</small>
                          </Button>
                        )}
                        {field.field === 'extSitesCS' &&
                          hasSavedCouchsurfingHandle &&
                          fieldValue?.trim() && (
                            <CouchsurfingProfileAction
                              handle={fieldValue}
                              intent="primary"
                            >
                              <small>{t('Test')}</small>
                            </CouchsurfingProfileAction>
                          )}
                      </div>
                      {field.field === 'extSitesCS' &&
                        !hasSavedCouchsurfingHandle &&
                        fieldValue?.trim() && (
                          <p className="help-block text-break">
                            {field.testUrl(fieldValue)}
                          </p>
                        )}
                      {field.field === 'extSitesWS' && (
                        <p className="help-block">
                          {t(
                            'Copy the profile ID from your Warmshowers profile URL.',
                          )}
                        </p>
                      )}
                    </div>
                  );
                })}
              </section>

              <p>
                <Button
                  type="submit"
                  intent="primary"
                  size="lg"
                  className="profile-editor-save"
                  disabled={!hasChanges}
                >
                  {t('Save')}
                </Button>
              </p>

              {legacyAccounts.length > 0 && (
                <div className="legacy-social-connections">
                  <hr />
                  <h4>{t('Legacy connections')}</h4>
                  <p className="text-muted">
                    {t(
                      'New social account connections are no longer supported. You can delete previously stored connection data here.',
                    )}
                  </p>
                  <ul className="list-unstyled">
                    {legacyAccounts.map(provider => (
                      <li key={provider}>
                        <span className="legacy-social-provider text-capitalize">
                          {provider} <small>{t('Legacy')}</small>
                        </span>{' '}
                        <Button
                          type="button"
                          intent="danger"
                          size="sm"
                          onClick={() => handleRemoveSocialAccount(provider)}
                        >
                          {t('Delete')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="panel-footer">
              <small className="text-muted">
                {t(
                  'Adding links to other hospitality networks or a Nostr public key is optional.',
                )}
              </small>
            </div>
          </div>
        </fieldset>
      </form>

      {authUrl && (
        <p>
          <a href={authUrl} target="_blank" rel="noopener noreferrer">
            {t('Authorise the remote signer')}
          </a>
        </p>
      )}
      {busy && <p role="status">{t('Waiting for signing or saving…')}</p>}

      {statusMessage && (
        <p className="help-block" role="status">
          {statusMessage}
        </p>
      )}
    </ProfileEditPage>
  );
}
