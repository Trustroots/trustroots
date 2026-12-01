import React, { useEffect, useState } from 'react';
import { Button } from '@trustroots/ui/Button';
import { useTranslation } from 'react-i18next';
import * as contacts from '@/modules/contacts/client/api/contacts.api';
import * as experiences from '@/modules/experiences/client/api/experiences.api';
import * as feedback from '@/modules/references-thread/client/api/reference-thread.api';
import type { ContactRecord } from '@/modules/contacts/client/types';
import type { ExperienceMine } from '@/modules/experiences/shared/experience';
import {
  connectionAccounts,
  contactState,
  memberId,
  type ConnectionAccount,
} from './connection';
import { readApiError } from '@/modules/users/client/utils/api-error';
import { useSettings } from '@trustroots/core/app-context';
import { getProfileExperiencesPath } from '@trustroots/core/navigation-links';
import { DAYS_TO_REPLY } from '@/modules/experiences/client/utils/constants';
import RemoveContact from '@/modules/contacts/client/components/RemoveContact';

interface Member {
  _id: string;
  username?: string;
  displayName?: string;
  public?: boolean;
  roles?: string[];
  blocked?: string[];
  connectionAvailable?: boolean;
}
interface Props {
  viewer: Member;
  member: Member;
  available?: boolean;
  contactRefreshKey?: string;
  onContactRemoved?: (contact: ContactRecord) => void;
}
type Source<T> =
  | { status: 'loading' | 'error' | 'unavailable' }
  | { status: 'ready'; data: T };

/** Each source can be retried independently; unmounted/past-pair reads are ignored. */
function useSource<T>(
  load: () => Promise<T>,
  enabled: boolean,
  refreshKey?: string,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Source<T>>({
    status: enabled ? 'loading' : 'unavailable',
  });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setState({ status: 'loading' });
    load().then(
      data => {
        if (active) setState({ status: 'ready', data });
      },
      () => {
        if (active) setState({ status: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, enabled, refreshKey]);
  return { state, setState, retry: () => setAttempt(value => value + 1) };
}

async function loadFeedback(id: string) {
  try {
    const answer = await feedback.get(id);
    return { answer, eligible: Boolean(answer) };
  } catch (error) {
    const parsed = readApiError(error);
    if (
      parsed.status === 404 &&
      typeof parsed.data.allowCreatingReference === 'boolean'
    ) {
      return { answer: null, eligible: parsed.data.allowCreatingReference };
    }
    throw error;
  }
}

export default function YourConnection({
  viewer,
  member,
  available = true,
  contactRefreshKey,
  onContactRemoved,
}: Props) {
  const { referencesEnabled = false } = useSettings();
  const permitted =
    available &&
    viewer.public === true &&
    member.connectionAvailable === true &&
    Boolean(member.username) &&
    viewer._id !== member._id &&
    ![viewer, member].some(person =>
      person.roles?.some(role => ['suspended', 'shadowban'].includes(role)),
    );
  if (!permitted) return null;
  return (
    <ConnectionPair
      key={`${viewer._id}:${member._id}:${referencesEnabled}:${viewer.blocked?.includes(member._id)}`}
      viewer={viewer}
      member={member}
      referencesEnabled={referencesEnabled}
      contactRefreshKey={contactRefreshKey}
      onContactRemoved={onContactRemoved}
    />
  );
}

function ConnectionPair({
  viewer,
  member,
  referencesEnabled,
  contactRefreshKey,
  onContactRemoved,
}: Props & { referencesEnabled: boolean }) {
  const { t } = useTranslation('contacts');
  const { t: te } = useTranslation('experiences');
  const contact = useSource<ContactRecord | null>(
    () => contacts.getByUserId(member._id),
    true,
    contactRefreshKey,
  );
  const experience = useSource<ExperienceMine | null>(
    () => experiences.readMine({ userWith: member._id }),
    referencesEnabled,
  );
  const reference = useSource(
    () => loadFeedback(member._id),
    referencesEnabled,
  );
  const [showRemove, setShowRemove] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mutationError, setMutationError] = useState(false);
  const [pendingAnswer, setPendingAnswer] = useState<'yes' | 'no' | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  const [changing, setChanging] = useState(false);
  const [feedbackAllowed, setFeedbackAllowed] = useState(true);
  const [contactChangesAllowed, setContactChangesAllowed] = useState(true);
  const canConnect =
    contactChangesAllowed && !viewer.blocked?.includes(member._id);
  const canAnswer =
    reference.state.status === 'ready' &&
    reference.state.data.eligible &&
    feedbackAllowed;
  const record = contact.state.status === 'ready' ? contact.state.data : null;
  const accounts =
    experience.state.status === 'ready'
      ? connectionAccounts(experience.state.data, viewer._id, member._id)
      : { yours: null, theirs: null };
  // Async writes may finish after navigation; state belongs only to this keyed pair.
  async function answer(value: 'yes' | 'no') {
    setSaving(true);
    setPendingAnswer(value);
    setMutationError(false);
    try {
      await feedback.send(value, member._id);
      reference.setState({
        status: 'ready',
        data: {
          answer: { reference: value, created: new Date() },
          eligible: true,
        },
      });
      setChanging(false);
      setPendingAnswer(null);
    } catch (error) {
      setMutationError(true);
      if ([403, 404].includes(readApiError(error).status || 0)) {
        setFeedbackAllowed(false);
      } else {
        // Recheck server eligibility while retaining the last confirmed answer.
        try {
          setFeedbackAllowed((await loadFeedback(member._id)).eligible);
        } catch {
          /* The previous answer remains authoritative until refreshed. */
        }
      }
    } finally {
      setSaving(false);
    }
  }
  async function removeContact(contactId: string) {
    setRemoving(true);
    setRemoveError(false);
    try {
      await contacts.remove(contactId);
    } catch (error) {
      const { status } = readApiError(error);
      // A missing contact has already been removed by the other member.
      if (status !== 404) {
        if (status === 403) setContactChangesAllowed(false);
        setRemoveError(true);
        return;
      }
    } finally {
      setShowRemove(false);
      contact.retry();
      setRemoving(false);
    }
    onContactRemoved?.(record!);
  }
  function sourceStatus(source: Source<unknown>, retry: () => void) {
    if (source.status === 'ready') return null;
    if (source.status === 'error')
      return (
        <p role="alert">
          {t('Could not load this section.')}{' '}
          <Button type="button" variant="link" size="sm" onClick={retry}>
            {t('Retry')}
          </Button>
        </p>
      );
    return (
      <p>{source.status === 'loading' ? t('Loading…') : t('Unavailable')}</p>
    );
  }
  function accountDetails(account: ConnectionAccount | null, yours: boolean) {
    if (!account)
      return <p className="tw:text-muted">{t('No Experience shared yet.')}</p>;
    const { met, host, guest } = account.interactions ?? {};
    const metInPerson = met === true || host === true || guest === true;
    return (
      <>
        <div className="tw:mb-3 tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:text-sm tw:text-muted">
          <span>
            {t('Written by {{name}}', {
              name: yours
                ? viewer.displayName || viewer.username
                : member.displayName || member.username,
            })}
          </span>
          {typeof account.public === 'boolean' && (
            <span className="tw:rounded-sm tw:bg-[#eef5f3] tw:px-2 tw:py-0.5 tw:text-[#295c50]">
              {account.public ? t('Public') : t('Awaiting publication')}
            </span>
          )}
        </div>
        {yours && account.public === false && (
          <p className="tw:mb-2 tw:text-sm tw:text-muted">
            {te(
              'Your experience will become public when {{name}} shares their experience, or at most in {{count}} days.',
              {
                name: member.displayName || member.username,
                count: DAYS_TO_REPLY,
              },
            )}
          </p>
        )}
        <table
          className="tw:mb-2 tw:w-full tw:border-collapse tw:text-sm tw:[&_tr]:border-b tw:[&_tr]:border-solid tw:[&_tr]:border-black/10 tw:[&_tr:last-child]:border-b-0 tw:[&_th]:w-[45%] tw:[&_th]:py-2 tw:[&_th]:pe-3 tw:[&_th]:text-start tw:[&_th]:align-top tw:[&_th]:font-normal tw:[&_th]:text-muted tw:[&_td]:py-2 tw:[&_td]:align-top"
          aria-label={yours ? t('Your Experience') : t('Their Experience')}
        >
          <tbody>
            <tr>
              <th scope="row">{t('Met in person')}</th>
              <td>{metInPerson ? t('Yes') : t('Not recorded')}</td>
            </tr>
            {account.interactions?.host === true && (
              <tr>
                <th scope="row">{t('Hosting')}</th>
                <td>
                  {yours
                    ? t('You hosted this member')
                    : t('This member hosted you')}
                </td>
              </tr>
            )}
            {account.interactions?.guest === true && (
              <tr>
                <th scope="row">{t('Staying')}</th>
                <td>
                  {yours
                    ? t('This member hosted you')
                    : t('You hosted this member')}
                </td>
              </tr>
            )}
            {account.recommend !== undefined && (
              <tr>
                <th scope="row">{t('Recommendation')}</th>
                <td>
                  {account.recommend === 'yes'
                    ? t('Yes')
                    : account.recommend === 'no'
                      ? t('No')
                      : t('Not recorded')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {account.feedbackPublic !== undefined && (
          <blockquote className="tw:my-3 tw:border-s-3 tw:border-solid tw:border-black/10 tw:ps-3 tw:text-sm tw:whitespace-pre-wrap">
            {account.feedbackPublic}
          </blockquote>
        )}
      </>
    );
  }
  const connection = contactState(record, viewer._id);
  return (
    <section
      aria-label={t('Your connection')}
      className="tw:mb-6 tw:rounded-lg tw:border tw:border-solid tw:border-black/10 tw:bg-white tw:p-4 tw:wrap-anywhere tw:sm:p-5"
    >
      <header className="tw:mb-3">
        <h2 className="tw:mb-1.5 tw:text-xl">{t('Your connection')}</h2>
        <p className="tw:mb-2 tw:text-sm tw:text-muted">
          {t(
            'Only you can see this panel. Published Experiences remain public.',
          )}
        </p>
      </header>
      <section
        aria-label={t('Contact')}
        className="tw:border-t tw:border-solid tw:border-black/10 tw:py-4"
      >
        <h3 className="tw:mb-2.5 tw:text-base tw:font-semibold">
          {t('Contact')}
        </h3>
        {sourceStatus(contact.state, contact.retry)}
        {contact.state.status === 'ready' && (
          <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1">
            <span>
              {connection === 'absent'
                ? t('No contact')
                : connection === 'incoming'
                  ? t('Incoming contact request')
                  : connection === 'outgoing'
                    ? t('Outgoing contact request')
                    : t('Confirmed contact')}
            </span>
            {canConnect && (
              <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1">
                {connection === 'absent' && (
                  <a href={`/contact-add/${member._id}`}>{t('Add contact')}</a>
                )}
                {connection === 'incoming' && record?._id && (
                  <a href={`/contact-confirm/${record._id}`}>
                    {t('Confirm contact')}
                  </a>
                )}
                {record?._id && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={() => setShowRemove(true)}
                  >
                    {connection === 'confirmed'
                      ? t('Remove contact')
                      : connection === 'incoming'
                        ? t('Decline request')
                        : t('Cancel request')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {removeError && (
          <p role="alert">
            {t('Could not save your change. Please try again.')}
          </p>
        )}
      </section>
      <div className="tw:grid tw:gap-3 tw:sm:grid-cols-2">
        <section
          aria-label={t('Your Experience')}
          className="tw:min-w-0 tw:rounded-md tw:border tw:border-solid tw:border-black/10 tw:p-4"
        >
          <h3 className="tw:mb-2.5 tw:text-base tw:font-semibold">
            {t('Your Experience')}
          </h3>
          {sourceStatus(experience.state, experience.retry)}
          {experience.state.status === 'ready' && (
            <>
              {accountDetails(accounts.yours, true)}
              <a
                href={
                  accounts.yours
                    ? `/profile/${member.username}/experiences`
                    : getProfileExperiencesPath(member.username!)
                }
              >
                {accounts.yours
                  ? t('View Experiences')
                  : t('Share your experience')}
              </a>
            </>
          )}
        </section>
        <section
          aria-label={t('Their Experience')}
          className="tw:min-w-0 tw:rounded-md tw:border tw:border-solid tw:border-black/10 tw:p-4"
        >
          <h3 className="tw:mb-2.5 tw:text-base tw:font-semibold">
            {t('Their Experience')}
          </h3>
          {sourceStatus(experience.state, experience.retry)}
          {experience.state.status === 'ready' &&
            accountDetails(accounts.theirs, false)}
        </section>
      </div>
      <section
        aria-label={t('Private message feedback')}
        className="tw:mt-4 tw:border-t tw:border-solid tw:border-black/10 tw:pt-4"
      >
        <h3 className="tw:mb-2.5 tw:text-base tw:font-semibold">
          {t('Private message feedback')}
        </h3>
        {sourceStatus(reference.state, reference.retry)}
        {reference.state.status === 'ready' && (
          <>
            <p>
              {t(
                'Do you find messages from this person to be polite, respectful and in the spirit of Trustroots?',
              )}
            </p>
            <p className="tw:mb-2 tw:text-sm tw:text-muted">
              {t("Your response won't be visible to them.")}
            </p>
            <p>
              {reference.state.data.answer
                ? reference.state.data.answer.reference === 'yes'
                  ? t('Yes')
                  : t('No')
                : t('Not recorded')}
            </p>
            {canAnswer && (
              <>
                {reference.state.data.answer && !changing ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={() => setChanging(true)}
                  >
                    {t('Change')}
                  </Button>
                ) : (
                  <div
                    role="group"
                    aria-label={t('Your answer')}
                    className="tw:flex tw:gap-2"
                  >
                    <Button
                      type="button"
                      disabled={saving}
                      variant="outline"
                      size="sm"
                      onClick={() => void answer('yes')}
                    >
                      {t('Yes')}
                    </Button>
                    <Button
                      type="button"
                      disabled={saving}
                      variant="outline"
                      size="sm"
                      onClick={() => void answer('no')}
                    >
                      {t('No')}
                    </Button>
                  </div>
                )}
              </>
            )}
            {mutationError && (
              <p role="alert">
                {t('Could not save your change. Please try again.')}{' '}
                {canAnswer && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    disabled={saving}
                    onClick={() => void answer(pendingAnswer!)}
                  >
                    {t('Retry')}
                  </Button>
                )}
              </p>
            )}
          </>
        )}
      </section>
      {record?._id && showRemove && (
        <RemoveContact
          contact={{ ...record, userFrom: memberId(record.userFrom) }}
          selfId={viewer._id}
          show
          inProgress={removing}
          onRemove={() => void removeContact(record._id!)}
          onCancel={() => setShowRemove(false)}
        />
      )}
    </section>
  );
}
