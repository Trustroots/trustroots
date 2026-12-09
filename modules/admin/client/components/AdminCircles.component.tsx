import { useNavigate, useParams } from '@tanstack/react-router';
import { Input } from '@trustroots/ui/Input';
import { Textarea } from '@trustroots/ui/Textarea';
import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { getCircles, saveCircle, type AdminCircle } from '../api/circles.api';
import { getUserByUsername } from '../api/users.api';
import AdminHeader from './AdminHeader.component';
import RichText from '@/modules/core/client/components/RichText';
import MemberSearchCard from '@/modules/users/client/components/MemberSearchCard.component';
import { Button } from '@trustroots/ui/Button';

const autosaveDelay = 500;

const suggestedColours = [
  '1e3a8a',
  '1e40af',
  '065f46',
  '166534',
  '854d0e',
  '92400e',
  '9a3412',
  '991b1b',
  '6b21a8',
  '86198f',
  '155e75',
  '334155',
];

const emptyCircle: AdminCircle = {
  label: '',
  color: suggestedColours[0],
  public: true,
  attribution: '',
  attribution_url: '',
  description: '',
};

function channelLuminance(value: number) {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function whiteLabelIsReadable(color: string) {
  if (!/^[0-9a-fA-F]{6}$/.test(color)) return true;
  const luminance = [0, 2, 4]
    .map(offset =>
      channelLuminance(parseInt(color.slice(offset, offset + 2), 16)),
    )
    .reduce(
      (total, channel, index) =>
        total + channel * [0.2126, 0.7152, 0.0722][index],
      0,
    );
  return 1.05 / (luminance + 0.05) >= 3;
}

function imageUrl(circle: AdminCircle) {
  if (!circle.image) return undefined;
  const version = circle.modified ? new Date(circle.modified).getTime() : 0;
  return `/uploads-circle/${circle.slug}/120x120.jpg${
    version ? `?v=${version}` : ''
  }`;
}

function saveErrorMessage(error: unknown) {
  return (
    (error as { response?: { data?: { message?: string } } })?.response?.data
      ?.message || 'Could not save circle.'
  );
}

export default function AdminCircles() {
  const { circle: circleSlug } = useParams({ strict: false });
  const navigate = useNavigate();
  const [sort, setSort] = useState<{
    key: 'label' | 'description' | 'count';
    descending: boolean;
  }>({ key: 'label', descending: false });
  const [circles, setCircles] = useState<AdminCircle[]>([]);
  const [circle, setCircle] = useState<AdminCircle>(emptyCircle);
  const [image, setImage] = useState<File | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState(0);
  const [invalidDraft, setInvalidDraft] = useState(false);
  const [organiserUsername, setOrganiserUsername] = useState('');
  const [organiserError, setOrganiserError] = useState<string | null>(null);
  const [lookingUpOrganiser, setLookingUpOrganiser] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const editorVersion = useRef(0);
  const organiserLookup = useRef<AbortController | null>(null);
  const hasEdits = Boolean(
    circle._id &&
    (!circleSlug || circle.slug === circleSlug) &&
    revision !== savedRevision,
  );
  const isAutosavePending = hasEdits && !error && !invalidDraft;

  async function loadCircles() {
    setCircles(await getCircles());
  }

  useEffect(() => {
    let active = true;
    getCircles()
      .then(data => {
        if (!active) return;
        setCircles(data);
        const selected = circleSlug
          ? data.find(item => item.slug === circleSlug)
          : emptyCircle;
        showCircle(selected ?? emptyCircle);
        if (!selected) setError('Circle not found.');
      })
      .catch(() => {
        if (active) setError('Could not load circles.');
      });
    return () => {
      active = false;
      editorVersion.current += 1;
      organiserLookup.current?.abort();
    };
  }, [circleSlug]);

  function clearSelectedImage() {
    setImage(null);
    if (imageInput.current) imageInput.current.value = '';
  }

  function showCircle(selected: AdminCircle) {
    editorVersion.current += 1;
    organiserLookup.current?.abort();
    organiserLookup.current = null;
    setLookingUpOrganiser(false);
    setOrganiserUsername('');
    setOrganiserError(null);
    setCircle({ ...selected });
    clearSelectedImage();
    setRevision(0);
    setSavedRevision(0);
    setInvalidDraft(false);
    setMessage(null);
    setError(null);
  }

  // The URL owns the selection: a Back that lands before the router renders
  // the new slug must not leave this circle in the form.
  function editCircle(selected: AdminCircle) {
    if (selected.slug === circleSlug) {
      showCircle(selected);
      return;
    }
    void navigate({
      to: selected.slug
        ? `/admin/circles/${encodeURIComponent(selected.slug)}`
        : '/admin/circles',
    });
  }

  async function addOrganiser() {
    const username = organiserUsername.trim().toLowerCase();
    if (!username || organiserLookup.current || saving.current) return;
    const lookup = new AbortController();
    organiserLookup.current = lookup;
    setLookingUpOrganiser(true);
    setOrganiserError(null);
    try {
      const result = await getUserByUsername(username, lookup.signal);
      if (lookup.signal.aborted) return;
      const member = result?.profile;
      if (!member?._id) {
        setOrganiserError('No member found with that username.');
      } else if (
        circle.organisers?.some(organiser => organiser._id === member._id)
      ) {
        setOrganiserError('This member is already listed.');
      } else {
        const { _id, username, displayName } = member;
        setCircle(current => ({
          ...current,
          organisers: [
            ...(current.organisers ?? []),
            { _id, username, displayName },
          ],
        }));
        markEdited();
        setOrganiserUsername('');
      }
    } catch (error) {
      if (lookup.signal.aborted) return;
      setOrganiserError(
        isAxiosError(error) && error.response?.status === 404
          ? 'No member found with that username.'
          : 'Could not look up the member.',
      );
    } finally {
      if (organiserLookup.current === lookup) {
        organiserLookup.current = null;
        setLookingUpOrganiser(false);
      }
    }
  }

  function markEdited() {
    if (circle._id) setRevision(current => current + 1);
    setMessage(null);
    setError(null);
    setInvalidDraft(false);
  }

  const saveEdits = useEffectEvent(async () => {
    if (!form.current?.checkValidity() || circle.label.trim().length < 2) {
      setInvalidDraft(true);
      return;
    }

    const version = editorVersion.current;
    saving.current = true;
    setIsSaving(true);
    try {
      const saved = await saveCircle(circle, image);
      if (editorVersion.current !== version) return;

      setCircles(current =>
        current.map(item => (item._id === saved._id ? saved : item)),
      );
      setCircle(current =>
        current === circle
          ? saved
          : { ...current, image: saved.image, modified: saved.modified },
      );
      if (image) {
        // The file input is disabled during upload to keep the selected file
        // associated with the request. Text edits can continue in the meantime.
        clearSelectedImage();
      }
      setSavedRevision(revision);
      setMessage('Circle saved.');
    } catch (requestError) {
      if (editorVersion.current === version) {
        setError(saveErrorMessage(requestError));
      }
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  });

  useEffect(() => {
    if (!isAutosavePending || isSaving || lookingUpOrganiser) return;
    const timer = window.setTimeout(() => void saveEdits(), autosaveDelay);
    return () => window.clearTimeout(timer);
  }, [isAutosavePending, isSaving, lookingUpOrganiser, revision]);

  useEffect(() => {
    if (!hasEdits) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [hasEdits]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (circle._id || circleSlug || saving.current || organiserLookup.current) {
      return;
    }
    saving.current = true;
    setIsSaving(true);
    setMessage(null);
    setError(null);
    try {
      const saved = await saveCircle(circle, image);
      setCircle(saved);
      clearSelectedImage();
      setMessage('Circle saved.');
      if (saved.slug && saved.slug !== circleSlug) {
        void navigate({
          to: `/admin/circles/${encodeURIComponent(saved.slug)}`,
        });
      }
      try {
        await loadCircles();
      } catch {
        setError('Circle saved, but the catalogue could not be reloaded.');
      }
    } catch (requestError) {
      setError(saveErrorMessage(requestError));
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  const update = (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const target = event.currentTarget;
    const { name, value } = target;
    const isCheckbox =
      target instanceof HTMLInputElement && target.type === 'checkbox';
    const nextValue = isCheckbox ? (target as HTMLInputElement).checked : value;
    setCircle(current => ({
      ...current,
      [name]: nextValue,
    }));
    markEdited();
  };

  const sortedCircles = [...circles].sort((left, right) => {
    const comparison =
      sort.key === 'count'
        ? (left.count ?? 0) - (right.count ?? 0)
        : (left[sort.key] || '').localeCompare(right[sort.key] || '', 'en', {
            sensitivity: 'base',
            numeric: true,
          });
    return (
      (sort.descending ? -comparison : comparison) ||
      left.label.localeCompare(right.label)
    );
  });
  const columns = [
    { key: 'label', label: 'Name' },
    { key: 'description', label: 'Description' },
    { key: 'count', label: 'Members' },
  ] as const;

  return (
    <>
      <AdminHeader />
      <div className="tw:page-container admin-circles-page">
        <div className="admin-circles-heading">
          <div>
            <h2>Circles</h2>
            <p className="text-muted">
              Create and maintain the public circle catalogue.
            </p>
          </div>
          <Button
            disabled={isSaving || isAutosavePending}
            onClick={() => editCircle(emptyCircle)}
            type="button"
          >
            New circle
          </Button>
        </div>
        <div className="tw:grid-row">
          <div className="tw:md:grid-col-7">
            <div className="table-responsive">
              <table className="table admin-circles-table" aria-label="Circles">
                <thead>
                  <tr>
                    {columns.map(column => (
                      <th
                        key={column.key}
                        scope="col"
                        aria-sort={
                          sort.key === column.key
                            ? sort.descending
                              ? 'descending'
                              : 'ascending'
                            : 'none'
                        }
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSort(current => ({
                              key: column.key,
                              descending:
                                current.key === column.key
                                  ? !current.descending
                                  : false,
                            }))
                          }
                        >
                          {column.label}
                          <span aria-hidden="true">
                            {sort.key === column.key
                              ? sort.descending
                                ? ' ↓'
                                : ' ↑'
                              : ' ↕'}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedCircles.map(item => (
                    <tr
                      key={item._id}
                      className={circle._id === item._id ? 'active' : undefined}
                    >
                      <td>
                        <button
                          className="admin-circles-table__name"
                          onClick={() => editCircle(item)}
                          disabled={isSaving || isAutosavePending}
                          type="button"
                        >
                          {imageUrl(item) ? (
                            <img
                              src={imageUrl(item)}
                              alt=""
                              width="40"
                              height="40"
                              loading="lazy"
                            />
                          ) : (
                            <span
                              className="admin-circles-table__placeholder"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {item.label}
                            {!item.public && (
                              <span className="admin-circles-table__hidden text-muted">
                                Hidden
                              </span>
                            )}
                          </span>
                        </button>
                      </td>
                      <td>{item.description || '—'}</td>
                      <td>{item.count ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="tw:md:grid-col-5">
            {circle.slug && (
              <p>
                <a href={`/circles/${encodeURIComponent(circle.slug)}`}>
                  View circle
                </a>
              </p>
            )}
            <form onSubmit={submit} ref={form}>
              <div role="status">
                {circle._id && (isSaving || isAutosavePending)
                  ? 'Saving…'
                  : !hasEdits &&
                    message && <span className="text-success">{message}</span>}
              </div>
              {invalidDraft && (
                <p role="alert" className="text-danger">
                  Changes are unsaved. Check the name, colour and attribution
                  URL.
                </p>
              )}
              {error && (
                <div>
                  <p role="alert" className="text-danger">
                    {error}
                  </p>
                  {hasEdits && (
                    <Button
                      type="button"
                      variant="outline"
                      intent="primary"
                      size="sm"
                      onClick={() => setError(null)}
                    >
                      Retry saving
                    </Button>
                  )}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="circle-label">Name</label>
                <Input
                  id="circle-label"
                  name="label"
                  onChange={update}
                  required
                  value={circle.label}
                />
                <p className="help-block">
                  The URL slug is generated from the name when the circle is
                  created and stays the same if the name changes.
                </p>
              </div>
              <div className="form-group">
                <label htmlFor="circle-description">Description</label>
                <Textarea
                  fieldSize="md"
                  id="circle-description"
                  name="description"
                  onChange={update}
                  maxLength={4000}
                  rows={4}
                  value={circle.description || ''}
                />
                <p className="help-block">
                  Up to 4000 characters. Add a link with{' '}
                  <code>[Link text](https://example.org/)</code>.
                </p>
                <section aria-label="Description preview">
                  <h3>Description preview</h3>
                  <RichText
                    content={circle.description || ''}
                    allowLinks
                    allowMarkdownLinks
                  />
                </section>
              </div>
              <fieldset className="form-group" disabled={isSaving}>
                <legend>Circle organisers</legend>
                {!!circle.organisers?.length && (
                  <ul className="web-section-list admin-circle-organisers">
                    {circle.organisers.map(member => {
                      const name =
                        member.displayName ||
                        member.username ||
                        'Deleted member';
                      const remove = (
                        <Button
                          variant="link"
                          size="xs"
                          type="button"
                          aria-label={`Remove ${name}`}
                          disabled={lookingUpOrganiser}
                          onClick={() => {
                            setCircle(current => ({
                              ...current,
                              organisers: current.organisers?.filter(
                                organiser => organiser._id !== member._id,
                              ),
                            }));
                            markEdited();
                          }}
                        >
                          Remove
                        </Button>
                      );
                      const { username } = member;
                      return (
                        <li key={member._id}>
                          {username ? (
                            <MemberSearchCard
                              user={{ ...member, username }}
                              compact
                              action={remove}
                            />
                          ) : (
                            <div className="member-card-surface" data-compact>
                              {name} {remove}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <label htmlFor="circle-organiser-username">
                  Organiser username
                </label>
                <Input
                  id="circle-organiser-username"
                  aria-describedby="circle-organiser-help"
                  aria-invalid={Boolean(organiserError)}
                  disabled={lookingUpOrganiser}
                  value={organiserUsername}
                  onChange={event => {
                    setOrganiserUsername(event.currentTarget.value);
                    setOrganiserError(null);
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void addOrganiser();
                    }
                  }}
                />
                <p className="help-block" id="circle-organiser-help">
                  Add members who have agreed to be listed.
                </p>
                {organiserError && <p role="alert">{organiserError}</p>}
                <Button
                  type="button"
                  disabled={lookingUpOrganiser || !organiserUsername.trim()}
                  onClick={addOrganiser}
                >
                  Add organiser
                </Button>
              </fieldset>
              <div className="tw:grid-row">
                <div className="tw:sm:grid-col-4 form-group">
                  <label htmlFor="circle-color">Colour</label>
                  <Input
                    id="circle-color"
                    list="circle-colours"
                    maxLength={6}
                    minLength={6}
                    name="color"
                    onChange={update}
                    pattern="[0-9a-fA-F]{6}"
                    required
                    value={circle.color || ''}
                  />
                  <datalist id="circle-colours">
                    {suggestedColours.map(colour => (
                      <option key={colour} value={colour} />
                    ))}
                  </datalist>
                  <p className="help-block">
                    Six hexadecimal characters. Suggested colours keep white
                    labels readable.
                  </p>
                  {circle.color && !whiteLabelIsReadable(circle.color) && (
                    <p className="help-block text-warning">
                      White labels will be hard to read on this colour.
                    </p>
                  )}
                </div>
                <div className="tw:sm:grid-col-8 form-group">
                  <label htmlFor="circle-image">Image</label>
                  <Input
                    accept="image/jpeg,image/png,image/gif"
                    id="circle-image"
                    disabled={isSaving}
                    onChange={event => {
                      setImage(event.currentTarget.files?.[0] || null);
                      markEdited();
                    }}
                    ref={imageInput}
                    type="file"
                  />
                </div>
              </div>
              {imageUrl(circle) && (
                <img
                  alt="Current circle"
                  className="admin-circle-image"
                  src={imageUrl(circle)}
                />
              )}
              <div className="checkbox">
                <label>
                  <input
                    checked={circle.public}
                    name="public"
                    onChange={update}
                    type="checkbox"
                  />{' '}
                  Public
                </label>
                <p className="help-block">
                  Hiding a circle removes it from the public catalogue.
                  Memberships stay in place.
                </p>
              </div>
              <div className="form-group">
                <label htmlFor="circle-attribution">Image attribution</label>
                <Input
                  id="circle-attribution"
                  name="attribution"
                  onChange={update}
                  value={circle.attribution || ''}
                />
              </div>
              <div className="form-group">
                <label htmlFor="circle-attribution-url">Attribution URL</label>
                <Input
                  id="circle-attribution-url"
                  name="attribution_url"
                  onChange={update}
                  type="url"
                  value={circle.attribution_url || ''}
                />
              </div>
              {!circle._id && !circleSlug && (
                <Button
                  intent="primary"
                  disabled={isSaving || lookingUpOrganiser}
                  type="submit"
                >
                  {isSaving ? 'Saving…' : 'Create circle'}
                </Button>
              )}
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
