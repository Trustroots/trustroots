// External dependencies
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import React from 'react';
import { useQuery } from '@tanstack/react-query';

// Internal dependencies
import { read as readExperiences } from '../api/experiences.api';
import LoadingIndicator from '@/modules/core/client/components/LoadingIndicator';
import PendingAuthoredExperiences from './PendingAuthoredExperiences';
import ExperienceCounts from './read-experiences/ExperienceCounts';
import type { ExperienceTagFilters } from './read-experiences/Meta';
import ExperienceCard from './read-experiences/Experience';
import ExperiencesSection from './read-experiences/ExperiencesSection';
import PublicExperiencesList from './read-experiences/PublicExperiencesList';
import NoContent from '@/modules/core/client/components/NoContent';
import type { Experience, ExperienceUser } from '../../shared/experience';

const NoContentWithChildren = NoContent as unknown as React.ComponentType<{
  icon: string;
  message: string;
  children?: React.ReactNode;
}>;

export type ExperienceAction = { href: string; label: string };

const noExperiences = {
  publicExperiences: [] as Experience[],
  pendingExperiences: [] as Experience[],
};

function splitExperiences(experiences: Experience[]) {
  return {
    publicExperiences: experiences.filter(experience => experience.public),
    pendingExperiences: experiences
      .filter(experience => !experience.public)
      .reverse(),
  };
}

/**
 * List of user's experiences
 */
interface Props {
  profile: ExperienceUser;
  authenticatedUser: ExperienceUser;
  experienceAction?: ExperienceAction;
  compact?: boolean;
  renderContact?: (memberId: string) => React.ReactNode;
  children?: (
    history: React.ReactNode,
    cardsByMember: ReadonlyMap<string, () => React.ReactNode>,
    loaded: boolean,
  ) => React.ReactNode;
}

export default function ListExperiences(props: Props) {
  const { profile, authenticatedUser, children, renderContact } = props;
  const {
    data,
    isPending: isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['experiences-received', profile._id, authenticatedUser._id],
    queryFn: () => readExperiences({ userTo: profile._id }),
    retry: false,
  });
  const history = (
    <History
      {...props}
      entries={data}
      isLoading={isLoading}
      isError={isError}
      retry={() => void refetch()}
    />
  );
  if (!children) return history;

  // Received entries are paired by the server, with one author per member.
  // Allow the contact list to place the same card in contact sort order.
  const isSelf = authenticatedUser._id === profile._id;
  const cards = new Map<string, () => React.ReactNode>();
  if (data && !isError) {
    for (const entry of data) {
      const memberId = entry.userFrom._id;
      cards.set(memberId, () => (
        <ExperienceCard
          key={entry._id}
          experience={entry}
          onReceiverProfile={isSelf}
        >
          {renderContact?.(memberId)}
        </ExperienceCard>
      ));
    }
  }
  const loaded = !!data && !isError;
  if (!isSelf) return children(history, cards, loaded);

  return (
    <PendingAuthoredExperiences
      userId={profile._id}
      received={cards}
      renderContact={renderContact}
    >
      {(pending, outgoing, ready) =>
        children(
          <>
            {pending}
            {history}
          </>,
          new Map([...cards, ...outgoing]),
          loaded && ready,
        )
      }
    </PendingAuthoredExperiences>
  );
}

function History({
  profile,
  authenticatedUser,
  experienceAction,
  renderContact,
  compact,
  entries,
  isLoading,
  isError,
  retry,
}: Props & {
  entries?: Experience[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
}) {
  const { t } = useTranslation('experiences') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const { publicExperiences, pendingExperiences } = entries
    ? splitExperiences(entries)
    : noExperiences;

  if (isLoading) {
    return <LoadingIndicator />;
  }

  if (isError) {
    return (
      <p role="alert">
        {t('Could not load experiences.')}{' '}
        <Button size="sm" onClick={retry}>
          {t('Try again')}
        </Button>
      </p>
    );
  }

  const hasPublicExperiences = publicExperiences.length > 0;
  const hasPendingExperiences = pendingExperiences.length > 0;

  const onReceiverProfile = authenticatedUser._id === profile._id;

  // No experiences
  if (!hasPendingExperiences && !hasPublicExperiences) {
    return (
      <NoContentWithChildren
        icon="users"
        message={
          onReceiverProfile
            ? t('No experiences received yet.')
            : t('No experiences yet.')
        }
      >
        {!onReceiverProfile && experienceAction && (
          <p>
            <br />
            <Button
              intent="primary"
              render={<a href={experienceAction.href} />}
            >
              {experienceAction.label}
            </Button>
          </p>
        )}
      </NoContentWithChildren>
    );
  }

  const needsReply = (experience: Experience) =>
    onReceiverProfile && !experience.response && !experience.replyBlocked;
  const pendingAwaitingReply = pendingExperiences.filter(needsReply);
  const otherPending = pendingExperiences.filter(
    experience => !needsReply(experience),
  );

  function renderGroups(
    filtered: Experience[],
    tagFilters?: ExperienceTagFilters,
  ) {
    const awaitingReply = [
      ...pendingAwaitingReply,
      ...filtered.filter(needsReply),
    ];
    const otherPublic = filtered.filter(experience => !needsReply(experience));

    return (
      <>
        {awaitingReply.length > 0 && (
          <section aria-labelledby="experiences-awaiting-reply-heading">
            <h3 id="experiences-awaiting-reply-heading">
              {t('Experiences awaiting your reply')}
            </h3>
            <ExperiencesSection
              renderContact={renderContact}
              experiences={awaitingReply}
              onReceiverProfile
              tagFilters={tagFilters}
            />
          </section>
        )}
        {otherPending.length > 0 && (
          <>
            <div className="tw:grid-row">
              <div className="tw:grid-col-12 tw:sm:grid-col-6">
                <h4 className="text-muted">
                  {t('Experiences pending publishing') as string}
                </h4>
              </div>
            </div>
            <ExperiencesSection
              renderContact={renderContact}
              experiences={otherPending}
              onReceiverProfile={onReceiverProfile}
            />
          </>
        )}
        <ExperiencesSection
          renderContact={renderContact}
          experiences={otherPublic}
          onReceiverProfile={onReceiverProfile}
          tagFilters={tagFilters}
        />
      </>
    );
  }

  if (compact) return renderGroups(publicExperiences);

  return (
    <>
      {hasPublicExperiences && (
        <ExperienceCounts experiences={publicExperiences} />
      )}
      <PublicExperiencesList key={profile._id} experiences={publicExperiences}>
        {renderGroups}
      </PublicExperiencesList>
    </>
  );
}
