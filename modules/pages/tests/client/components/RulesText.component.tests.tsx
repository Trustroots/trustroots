import React from 'react';
import { render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import RulesText from '@/modules/pages/client/components/RulesText.component';

describe('<RulesText />', () => {
  it('renders all high-level rule statements', () => {
    render(<RulesText />);
    expect(
      screen.getByText('You must be 18 years old or older to use Trustroots.'),
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        'Trustroots is more than a hosting platform for travellers. We want a world that encourages trust, adventure and intercultural connections. For that to happen through Trustroots, we have written down some basic rules that apply to everyone. Please respect these rules:',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Trustroots is a community for trust, adventure and intercultural connections. Do not use it to look for dates or romantic partners, or for other purposes that could cross people’s boundaries.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'We don’t tolerate discrimination based on race, ethnicity, nationality, religion, gender, gender identity, sexual orientation, disability, age, lifestyle or any other personal characteristic.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Be a human being: write messages specifically for their recipient/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /We try to keep our rules simple and we value transparency/,
      ),
    ).toBeInTheDocument();
  });

  it('links the consent rule to the accountability guidelines in a new tab', () => {
    render(<RulesText />);
    const link = screen.getByRole('link', {
      name: 'guidelines on accountability',
    });
    expect(link.closest('li')).toHaveTextContent(
      'Harassment and abuse of any kind are not allowed. Be kind, respect boundaries and act with mutual consent. For more information about consent, read our guidelines on accountability.',
    );
    expect(link).toHaveAttribute(
      'href',
      'https://team.trustroots.org/accountability/',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
