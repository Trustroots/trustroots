// External dependencies
import { useTranslation } from 'react-i18next';
import { cn } from '@trustroots/ui/cn';
import React from 'react';

// Internal dependencies
import { useLanguagesQuery } from '@/modules/core/client/api/languages.api';

import {
  languageLevelLabels,
  type LanguageLevels,
} from '../../shared/language-levels';

export default function LanguageList({
  languages = [],
  summary = false,
  className,
  emphasisedLanguages = [],
  languageLevels = {},
}: {
  languages?: string[];
  summary?: boolean;
  className?: string;
  emphasisedLanguages?: string[];
  languageLevels?: LanguageLevels;
}) {
  const { t } = useTranslation(['languages', 'users']) as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const { data: languageNames, isLoading } = useLanguagesQuery() as {
    data?: Record<string, string>;
    isLoading: boolean;
  };

  if (isLoading || !languages.length) {
    return null;
  }

  return (
    <ul
      className={cn(
        summary &&
          'tw:m-0 tw:grid tw:list-none tw:gap-1.5 tw:p-0 tw:text-[13px] tw:wrap-anywhere',
        className,
      )}
    >
      {languages.map(code => {
        const name = languageNames?.[code]
          ? t(languageNames[code], { ns: 'languages' })
          : code;
        const level = languageLevels[code];
        const label = level && t(languageLevelLabels[level], { ns: 'users' });
        return (
          <li
            key={code}
            className={cn(
              summary &&
                'tw:flex tw:flex-wrap tw:items-baseline tw:justify-between tw:gap-x-2 tw:gap-y-0.5',
            )}
          >
            {emphasisedLanguages.includes(code) ? (
              <strong>{name}</strong>
            ) : (
              name
            )}
            {label &&
              (summary ? (
                <span className="tw:rounded-md tw:bg-slate-100 tw:px-1.5 tw:py-0.5 tw:text-[12px] tw:text-slate-700">
                  {label}
                </span>
              ) : (
                ` — ${label.toLowerCase()}`
              ))}
          </li>
        );
      })}
    </ul>
  );
}
