import React from 'react';
import { Trans, useTranslation } from 'react-i18next';

/**
 * Rules text component that adds our rules as paragraphs.
 * Usage: `<RulesText />`
 */
export default function RulesText() {
  const { t } = useTranslation('pages');
  const text = (key: string) => t(key) as string;

  return (
    <>
      <p>
        {text(
          'Trustroots is more than a hosting platform for travellers. We want a world that encourages trust, adventure and intercultural connections. For that to happen through Trustroots, we have written down some basic rules that apply to everyone. Please respect these rules:',
        )}
      </p>

      <ul>
        <li>{text('You must be 18 years old or older to use Trustroots.')}</li>
        <li>
          {text(
            'Harassment and abuse of any kind are not allowed. Be kind, respect boundaries and act with mutual consent.',
          )}{' '}
          <Trans t={t} ns="pages">
            For more information about consent, read our{' '}
            <a
              href="https://team.trustroots.org/accountability/"
              target="_blank"
              rel="noopener noreferrer"
            >
              guidelines on accountability
            </a>
            .
          </Trans>
        </li>
        <li>
          {text(
            'Trustroots is a community for trust, adventure and intercultural connections. Do not use it to look for dates or romantic partners, or for other purposes that could cross people’s boundaries.',
          )}
        </li>
        <li>
          {text(
            'We don’t tolerate discrimination based on race, ethnicity, nationality, religion, gender, gender identity, sexual orientation, disability, age, lifestyle or any other personal characteristic.',
          )}
        </li>
        <li>{text('Be friendly and know when to stop messaging someone.')}</li>
        <li>
          {text(
            'We have no tolerance for spam, ads and other objectionable content.',
          )}
        </li>
        <li>
          {text(
            'Be a human being: write messages specifically for their recipient.',
          )}
        </li>
        <li>
          {text(
            "Respect copyrights: stay within your rights if you want to share other people's texts and images - check their legal status!",
          )}
        </li>
        <li>
          {text(
            'Make your own profile. One person, one profile — use your alias or real name; but never impersonate someone else, real or imaginary.',
          )}
        </li>
        <li>{text('Be yourself, helpful, kind, responsible.')}</li>
        <li>
          {text(
            "Our currency is hospitality: don't ask or accept any form of monetary exchange to use Trustroots.",
          )}
        </li>
      </ul>

      <p>
        {text(
          'If you ignore these rules, we might stop our services for you without further notice.',
        )}
      </p>

      <p>
        {text(
          "We try to keep our rules simple and we value transparency. We'll update these rules as needed.",
        )}
      </p>
    </>
  );
}
