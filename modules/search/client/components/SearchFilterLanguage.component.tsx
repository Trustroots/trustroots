// External dependencies
import { useTranslation } from 'react-i18next';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Internal dependencies
import LanguageSelect from '@/modules/core/client/components/LanguageSelect';
import { useAuth } from '@/modules/core/client/react-app/auth';
import SearchFilterSwitch from './SearchFilterSwitch.component';

const queryClient = new QueryClient();

export default function SearchFilterLanguage({
  onChangeLanguages,
  preSelectedLanguages,
}: {
  onChangeLanguages: (languages: string[]) => void;
  preSelectedLanguages: string[];
}) {
  const { t } = useTranslation('search');

  const myLanguages = useAuth().user?.languages ?? [];
  const matchesProfile =
    myLanguages.length === preSelectedLanguages.length &&
    myLanguages.every(code => preSelectedLanguages.includes(code));

  return (
    <QueryClientProvider client={queryClient}>
      <div role="group" aria-labelledby="filter-languages">
        <h4 id="filter-languages">{String(t('Spoken languages'))}</h4>
        {myLanguages.length > 0 && (
          <div className="tw:mb-3">
            <SearchFilterSwitch
              checked={matchesProfile}
              onChange={checked => onChangeLanguages(checked ? myLanguages : [])}
            >
              {t('Show only members who speak one of my languages')}
            </SearchFilterSwitch>
          </div>
        )}
        <LanguageSelect
          aria-labelledby="filter-languages"
          onChangeLanguages={onChangeLanguages}
          placeholder={String(t('Select languages…'))}
          selectedLanguages={preSelectedLanguages}
        />
      </div>
    </QueryClientProvider>
  );
}
