import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface DesktopProfileSectionsProps {
  about: React.ReactNode;
  hosting: React.ReactNode;
  contacts: React.ReactNode;
  experiences: React.ReactNode;
  openExperiences: boolean;
}

export default function DesktopProfileSections({
  about,
  hosting,
  contacts,
  experiences,
  openExperiences,
}: DesktopProfileSectionsProps) {
  const { t } = useTranslation('users');
  const end = useRef<HTMLElement>(null);
  const [approached, setApproached] = useState(openExperiences);
  const available = Boolean(experiences);

  useEffect(() => {
    if (!available || approached) return;
    if (openExperiences || typeof IntersectionObserver === 'undefined') {
      setApproached(true);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setApproached(true);
      },
      { rootMargin: '320px 0px' },
    );
    // The section is mounted whenever experiences are available.
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [available, approached, openExperiences]);

  return (
    <div className="tw:flex tw:flex-col tw:gap-5 tw:[&>section:last-child]:min-h-[calc(100dvh-var(--tr-header-height))]">
      <section id="profile-section-about" aria-label={t('About')}>
        {about}
      </section>
      <section id="profile-section-accommodation" aria-label={t('Hosting')}>
        {hosting}
      </section>
      {contacts && (
        <section id="profile-section-contacts" aria-label={t('Contacts')}>
          {contacts}
        </section>
      )}
      {available && (
        <section
          id="profile-section-experiences"
          aria-label={t('Experiences')}
          ref={end}
        >
          <div data-profile-experiences="">
            <h3>{t('Experiences')}</h3>
            {(approached || openExperiences) && experiences}
          </div>
        </section>
      )}
    </div>
  );
}
