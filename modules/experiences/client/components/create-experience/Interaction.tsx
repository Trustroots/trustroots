import React, { useId } from 'react';
import '@/config/client/i18n';
import { useTranslation } from 'react-i18next';
import type { ExperienceInteractions } from '../../../shared/experience';

export type InteractionAnswer = Omit<ExperienceInteractions, 'met'> & {
  met: boolean | null;
};

export default function Interaction({
  interactions,
  onChange,
}: {
  interactions: InteractionAnswer;
  onChange: (answer: InteractionAnswer) => void;
}) {
  const { t } = useTranslation('experiences');
  const id = useId();

  return (
    <div className="tw:mb-4">
      <h4 id={id}>{t('Did you meet in person?')}</h4>
      <div role="radiogroup" aria-labelledby={id} className="tw:flex tw:gap-5">
        {[true, false].map(met => (
          <label
            key={String(met)}
            className="tw:inline-flex tw:items-center tw:gap-2 tw:py-2"
          >
            <input
              type="radio"
              name={id}
              checked={interactions.met === met}
              onChange={() =>
                onChange(
                  met
                    ? { ...interactions, met }
                    : { met, host: false, guest: false },
                )
              }
            />
            {met ? t('Yes') : t('No')}
          </label>
        ))}
      </div>
      {interactions.met && (
        <fieldset className="tw:mt-3">
          <legend>{t('Did either of you host the other?')}</legend>
          {(['host', 'guest'] as const).map(key => (
            <label
              key={key}
              className="tw:flex tw:items-center tw:gap-2 tw:py-2"
            >
              <input
                type="checkbox"
                checked={interactions[key]}
                onChange={() =>
                  onChange({ ...interactions, [key]: !interactions[key] })
                }
              />
              {key === 'host' ? t('I hosted them') : t('They hosted me')}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
