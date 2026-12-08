import { Textarea } from '@trustroots/ui/Textarea';
import { Input } from '@trustroots/ui/Input';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useRef, useState } from 'react';
import { Button } from '@trustroots/ui/Button';
import {
  Modal,
  ModalHeader,
  ModalTitle,
  ModalBody,
  ModalFooter,
} from '@trustroots/ui/Modal';
import type { Event } from 'nostr-tools';
import { listFeaturedNostrNotes } from '@/modules/core/client/api/featured-nostr-notes.api';
import http, {
  getErrorMessage,
  getErrorResponse,
} from '@trustroots/core/http-client';
import FeaturedNostrNoteContent from '@/modules/core/client/components/FeaturedNostrNote.component';
import {
  FEATURED_NOTE_PUBLISH_RELAYS,
  FEATURED_NOTE_RELAYS,
  type FeaturedNostrNote,
} from '@/modules/core/shared/featured-nostr-notes.mts';
import {
  featureNostrNote,
  featureSignedNostrNote,
  publishNostrNoteDeletion,
  publishNostrTextNote,
  recordNostrNoteDeletion,
  removeFeaturedNostrNote,
  reviseFeaturedNostrNote,
  signNostrTextNote,
} from '../api/featured-nostr-notes.api';
import AdminChatActivity from './AdminChatActivity.component';
import AdminHeader from './AdminHeader.component';

type PendingDeletion = { note: FeaturedNostrNote; event?: Event };
type PendingPublication = { event: Event; acknowledgedRelays?: string[] };
type LinkDraft = { start: number; end: number; text: string; url: string };

function markdownLink({ text, url }: LinkDraft) {
  const label = text.trim();
  if (!label || /[[\]\r\n]/.test(label) || !/^https?:\/\//i.test(url.trim()))
    return;
  try {
    const destination = new URL(url).href
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29');
    return `[${label}](${destination})`;
  } catch {
    return undefined;
  }
}

const serviceProfileUrl = '/api/admin/nostr/service-profile';
const profileLabels = {
  published: 'Found on relay.trustroots.org',
  missing: 'Matching profile missing from relay.trustroots.org',
  unavailable: 'Could not check relay.trustroots.org',
  unchecked: 'Waiting for a valid signing key',
};

interface ServiceProfileStatus {
  publicKey: string | null;
  profile: keyof typeof profileLabels;
}

function NostrServiceProfile() {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const {
    data: checks,
    isFetching: checking,
    refetch,
  } = useQuery({
    queryKey: ['admin-nostr-service-profile'],
    queryFn: async ({ signal }) => {
      const options = { signal, timeout: 12_000 };
      const [serviceResult, nip05Result] = await Promise.allSettled([
        http.get<ServiceProfileStatus>(serviceProfileUrl, options),
        http.get<{ names?: { _?: string } }>(
          '/.well-known/nostr.json?name=_',
          options,
        ),
      ]);
      const service =
        serviceResult.status === 'fulfilled' ? serviceResult.value.data : null;
      let nip05 = 'Lookup failed';
      if (nip05Result.status === 'fulfilled' && nip05Result.value.data?.names) {
        const key = nip05Result.value.data.names._;
        nip05 = !key
          ? 'No key returned for _@trustroots.org'
          : 'Key returned without a loaded signing key to compare';
        if (key && service?.publicKey) {
          nip05 =
            key === service.publicKey
              ? 'Matches the signing key'
              : 'Does not match the signing key';
        }
      }
      return { service, nip05, checkedAt: new Date() };
    },
    retry: false,
  });
  const refreshStatus = () => void refetch();
  const publishProfile = useMutation({
    mutationFn: () => http.post(serviceProfileUrl),
    onSuccess: () => {
      setStatus('Trustroots profile published.');
      refreshStatus();
    },
    onError: cause => {
      const response = getErrorResponse(cause);
      const reference = response?.data?.ray_id ?? response?.headers?.['cf-ray'];
      const fallback =
        response?.status === 502
          ? 'The gateway returned HTTP 502. Publication is unconfirmed. Refresh status to check for the profile.'
          : 'Publication could not be confirmed. Refresh status to check for the profile.';
      const message = getErrorMessage(cause, fallback);
      setError(
        typeof reference === 'string'
          ? `${message} Request reference ${reference}.`
          : message,
      );
    },
  });
  const publishing = publishProfile.isPending;

  return (
    <section aria-labelledby="nostr-service-profile">
      <h2 id="nostr-service-profile">Trustroots service identity</h2>
      <p>
        Publish a signed public profile for _@trustroots.org on
        relay.trustroots.org. The production chat relay uses this profile to
        verify the service identity for Circle chat.
      </p>
      <table className="table">
        <caption>Service identity status</caption>
        <tbody>
          <tr>
            <th scope="row">Signing key</th>
            <td>
              {checks?.service?.publicKey ? (
                <>
                  Loaded <code>{checks.service.publicKey}</code>
                </>
              ) : checks?.service ? (
                'Missing or invalid'
              ) : checks ? (
                'Could not check the signing key'
              ) : (
                'Checking…'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">NIP-05 lookup</th>
            <td>{checks?.nip05 ?? 'Checking…'}</td>
          </tr>
          <tr>
            <th scope="row">Relay profile</th>
            <td>
              {checks
                ? checks.service
                  ? profileLabels[checks.service.profile]
                  : 'Could not check the relay profile'
                : 'Checking…'}
            </td>
          </tr>
        </tbody>
      </table>
      {checks && (
        <p>
          Last checked{' '}
          <time dateTime={checks.checkedAt.toISOString()}>
            {checks.checkedAt.toLocaleString()}
          </time>
        </p>
      )}
      <Button type="button" disabled={checking} onClick={refreshStatus}>
        {checking ? 'Checking status…' : 'Refresh status'}
      </Button>{' '}
      <Button
        type="button"
        disabled={publishing}
        onClick={() => {
          setStatus('');
          setError('');
          publishProfile.mutate();
        }}
      >
        {publishing ? 'Publishing…' : 'Publish Trustroots profile'}
      </Button>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export default function AdminNostr() {
  const queryClient = useQueryClient();
  const notesKey = ['admin-featured-nostr-notes'];
  const notesQuery = useQuery({
    queryKey: notesKey,
    queryFn: ({ signal }) => listFeaturedNostrNotes(signal),
    retry: false,
    staleTime: Infinity,
    refetchOnMount: 'always',
  });
  const notes = notesQuery.data ?? null;
  const setNotes = (next: FeaturedNostrNote[]) =>
    queryClient.setQueryData(notesKey, next);
  const [reference, setReference] = useState('');
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<FeaturedNostrNote | null>(null);
  const [link, setLink] = useState<LinkDraft | null>(null);
  const noteText = useRef<HTMLTextAreaElement>(null);
  const linkText = useRef<HTMLInputElement>(null);
  const linkUrl = useRef<HTMLInputElement>(null);
  const previousDraft = useRef('');
  const [publication, setPublication] = useState<PendingPublication | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setError] = useState('');
  const error =
    actionError || (notesQuery.isError ? 'Could not load featured notes.' : '');
  const [status, setStatus] = useState('');
  const [deletion, setDeletion] = useState<PendingDeletion | null>(null);
  const featuredNotes = notes ?? [];

  function recordFeaturedNote(note: FeaturedNostrNote) {
    const next = [...featuredNotes];
    const index = next.findIndex(entry => entry.id === note.id);
    if (index === -1) next.unshift(note);
    else next[index] = note;
    setNotes(next);
  }

  function changeDraft(value: string) {
    setDraft(value);
    setPublication(null);
  }

  function startEditing(note: FeaturedNostrNote) {
    previousDraft.current = draft;
    setEditing(note);
    changeDraft(note.content);
    setError('');
    setStatus('');
    noteText.current?.focus();
  }

  function closeEdit() {
    setEditing(null);
    changeDraft(previousDraft.current);
    setError('');
  }

  function openLinkEditor() {
    const textarea = noteText.current!;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    setLink({ start, end, text: draft.slice(start, end), url: '' });
  }

  function insertLink(
    event: React.FormEvent<HTMLFormElement>,
    link: LinkDraft,
  ) {
    event.preventDefault();
    const markdown = markdownLink(link);
    if (!markdown) return;
    changeDraft(draft.slice(0, link.start) + markdown + draft.slice(link.end));
    setLink(null);
    requestAnimationFrame(() => {
      noteText.current?.focus();
      noteText.current?.setSelectionRange(
        link.start + markdown.length,
        link.start + markdown.length,
      );
    });
  }

  async function publish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    let acknowledgedRelays = publication?.acknowledgedRelays;
    try {
      const signed = await (publication?.event ??
        (editing
          ? signNostrTextNote(draft, editing)
          : signNostrTextNote(draft)));
      if (!acknowledgedRelays) {
        setPublication({ event: signed });
        acknowledgedRelays = await publishNostrTextNote(signed);
        setPublication({ event: signed, acknowledgedRelays });
      }
      if (editing) {
        recordFeaturedNote(await reviseFeaturedNostrNote(editing.id, signed));
        closeEdit();
      } else {
        recordFeaturedNote(await featureSignedNostrNote(signed));
        setDraft('');
      }
      setPublication(null);
      setStatus(
        editing
          ? `Revision published to ${acknowledgedRelays.join(', ')} and updated on the homepage.`
          : `Note published to ${acknowledgedRelays.join(', ')} and featured on the homepage.`,
      );
    } catch (cause) {
      const message = getErrorMessage(
        cause,
        cause instanceof Error ? cause.message : 'Could not publish the note.',
      );
      setError(
        acknowledgedRelays
          ? `Published to ${acknowledgedRelays.join(', ')}. Could not save to the homepage. ${message}`
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  async function feature(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      recordFeaturedNote(await featureNostrNote(reference));
      setReference('');
      setStatus('Note featured on the homepage.');
    } catch (cause) {
      setError(
        getErrorMessage(
          cause,
          cause instanceof Error
            ? cause.message
            : 'Could not feature the note.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await removeFeaturedNostrNote(id);
      setNotes(featuredNotes.filter(note => note.id !== id));
      setStatus('Note removed from the homepage.');
    } catch (cause) {
      setError(getErrorMessage(cause, 'Could not remove the note.'));
    } finally {
      setBusy(false);
    }
  }

  async function requestDeletion({ note, event }: PendingDeletion) {
    setBusy(true);
    setError('');
    try {
      const signed = event ?? (await publishNostrNoteDeletion(note));
      setDeletion({ note, event: signed });
      await recordNostrNoteDeletion(note.id, signed);
      setNotes(featuredNotes.filter(entry => entry.id !== note.id));
      setDeletion(null);
      setStatus(
        'Deletion request published and note removed from the homepage.',
      );
    } catch (cause) {
      setError(
        getErrorMessage(
          cause,
          cause instanceof Error
            ? cause.message
            : 'Could not complete the deletion request.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function closeDeletion() {
    setDeletion(null);
    setError('');
  }

  return (
    <>
      <AdminHeader />
      <div className="tw:page-container">
        <h1>Featured Nostr notes</h1>
        <NostrServiceProfile />
        <AdminChatActivity />
        <h2>{editing ? 'Edit featured note' : 'Publish a note'}</h2>
        <p>
          Your NIP-07 browser signer will sign the note. Trustroots will publish
          it to {FEATURED_NOTE_PUBLISH_RELAYS.join(', ')} and feature it on the
          homepage.
        </p>
        {editing && !editing.article && (
          <p>
            This edit will publish an editable version and update the homepage.
            The original short note remains on Nostr.
          </p>
        )}
        <form onSubmit={publish}>
          <div className="form-group">
            <label htmlFor="nostr-note-text">Note text</label>
            <Textarea
              ref={noteText}
              id="nostr-note-text"
              fieldSize="md"
              rows={4}
              value={draft}
              onChange={event => changeDraft(event.target.value)}
              required
              disabled={busy}
              readOnly={Boolean(publication?.acknowledgedRelays)}
            />
            <Button
              type="button"
              onClick={openLinkEditor}
              disabled={busy || Boolean(publication?.acknowledgedRelays)}
            >
              Insert link
            </Button>
          </div>
          <Button type="submit" disabled={busy || !notes || !draft.trim()}>
            {publication?.acknowledgedRelays
              ? 'Retry homepage save'
              : editing
                ? 'Publish revision'
                : 'Publish and feature note'}
          </Button>
          {editing && (
            <Button type="button" disabled={busy} onClick={closeEdit}>
              {publication?.acknowledgedRelays ? 'Close editor' : 'Cancel edit'}
            </Button>
          )}
        </form>
        <h2>Feature an existing note</h2>
        <form onSubmit={feature}>
          <div className="form-group">
            <label htmlFor="featured-note-reference">
              Nostr note link or event ID
            </label>
            <Input
              id="featured-note-reference"
              value={reference}
              onChange={event => setReference(event.target.value)}
              required
              maxLength={2048}
              disabled={busy}
            />
          </div>
          <Button type="submit" disabled={busy || !notes || !reference.trim()}>
            Feature note
          </Button>
        </form>
        {!deletion && error && <p role="alert">{error}</p>}
        {!deletion && (busy || status || (!notes && !error)) && (
          <p role="status">
            {busy
              ? 'Updating featured notes…'
              : status || 'Loading featured notes…'}
          </p>
        )}
        <h2>On the homepage</h2>
        {notes?.length === 0 && <p>No featured notes.</p>}
        {featuredNotes.map(note => (
          <article key={note.id} className="well">
            <FeaturedNostrNoteContent note={note} />
            <Button
              disabled={busy || Boolean(editing || publication)}
              onClick={() => startEditing(note)}
            >
              Edit note
            </Button>{' '}
            <Button
              disabled={busy || editing?.id === note.id}
              onClick={() => void remove(note.id)}
            >
              Remove from homepage
            </Button>{' '}
            <Button
              disabled={busy || editing?.id === note.id}
              onClick={() => {
                setError('');
                setStatus('');
                setDeletion({ note });
              }}
            >
              Request Nostr deletion
            </Button>
          </article>
        ))}
      </div>
      {link && (
        <Modal
          open
          onClose={() => setLink(null)}
          initialFocus={link.start === link.end ? linkText : linkUrl}
        >
          <ModalHeader>
            <ModalTitle>Insert link</ModalTitle>
          </ModalHeader>
          <form onSubmit={event => insertLink(event, link)}>
            <ModalBody>
              <div className="form-group">
                <label htmlFor="nostr-link-text">Link text</label>
                <Input
                  id="nostr-link-text"
                  ref={linkText}
                  required
                  value={link.text}
                  onChange={event =>
                    setLink({ ...link, text: event.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="nostr-link-url">Web address</label>
                <Input
                  id="nostr-link-url"
                  ref={linkUrl}
                  type="url"
                  placeholder="https://example.org"
                  required
                  value={link.url}
                  onChange={event =>
                    setLink({ ...link, url: event.target.value })
                  }
                />
              </div>
            </ModalBody>
            <ModalFooter>
              <Button type="button" onClick={() => setLink(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!markdownLink(link)}>
                Insert
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {deletion && (
        <Modal open onClose={closeDeletion} dismissible={!busy}>
          <ModalHeader>
            <ModalTitle>Request Nostr deletion?</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <p>
              Sign a deletion request with the key that published this note.
              Trustroots will send it to {FEATURED_NOTE_RELAYS.join(', ')}.
              Trustroots will remove its copy once a relay accepts the request.
              Other relays and clients may retain copies.
            </p>
            {deletion.event && (
              <p>
                The request was published. Retry to remove the homepage copy.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
          </ModalBody>
          <ModalFooter>
            <Button disabled={busy} onClick={closeDeletion}>
              Cancel
            </Button>
            <Button
              intent="danger"
              disabled={busy}
              onClick={() => void requestDeletion(deletion)}
            >
              {busy
                ? 'Submitting…'
                : deletion.event
                  ? 'Retry homepage removal'
                  : 'Sign and request deletion'}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}
