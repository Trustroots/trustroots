import React from 'react';
import { render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import Meta from '@/modules/experiences/client/components/read-experiences/Meta';

describe('<Meta />', () => {
  it('renders a recommend label and interaction labels', () => {
    render(
      <Meta
        recommend="yes"
        interactions={{ guest: true, host: false, met: true }}
      />,
    );

    expect(screen.getByText('Recommend')).toBeInTheDocument();
    expect(screen.getByText('Guest')).toBeInTheDocument();
    const meeting = screen.getByText('Met in person');
    expect(meeting.querySelector('img')).toHaveAttribute(
      'src',
      '/img/icons/meeting-handshake.svg',
    );
    expect(screen.queryByText('Host')).not.toBeInTheDocument();
    expect(screen.queryByText('Not recommend')).not.toBeInTheDocument();
  });

  it('renders a negative recommend label', () => {
    render(
      <Meta
        recommend="no"
        interactions={{ guest: false, host: true, met: false }}
      />,
    );

    expect(screen.getByText('Not recommend')).toBeInTheDocument();
    expect(screen.getByText('Host')).toBeInTheDocument();
  });

  it('renders nothing when there are no labels', () => {
    const { container } = render(
      <Meta
        recommend="unknown"
        interactions={{ guest: false, host: false, met: false }}
      />,
    );

    expect(container.querySelectorAll('[data-slot="badge"]')).toHaveLength(0);
  });

  it('omits labels for unknown recommendation with false interactions', () => {
    render(
      <Meta
        recommend="unknown"
        interactions={{ guest: false, host: false, met: false }}
      />,
    );

    expect(screen.queryByText('Recommend')).not.toBeInTheDocument();
    expect(screen.queryByText('Not recommend')).not.toBeInTheDocument();
    expect(screen.queryByText('Guest')).not.toBeInTheDocument();
    expect(screen.queryByText('Host')).not.toBeInTheDocument();
    expect(screen.queryByText('Met in person')).not.toBeInTheDocument();
  });
});
