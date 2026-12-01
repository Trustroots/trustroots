import React from 'react';
import { render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import NoMeets from '@/modules/offers/client/components/NoMeets.component';

describe('<NoMeets />', () => {
  it('explains that there are no meetups', () => {
    render(<NoMeets />);

    expect(screen.getByText('No meetups to show.')).toBeVisible();
  });
});
