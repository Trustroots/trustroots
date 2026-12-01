import React, { type PropsWithChildren } from 'react';
import { render, screen, within } from '@testing-library/react';

import '@/config/client/i18n';
import Privacy from '@/modules/pages/client/components/Privacy.component';

vi.mock('@/modules/core/client/components/Board', async () => {
  const actualReact = await vi.importActual<typeof import('react')>('react');

  function MockBoard({ children }: PropsWithChildren) {
    return actualReact.createElement('div', null, children);
  }

  return { default: MockBoard };
});

describe('<Privacy />', () => {
  it('summarises current services and explains how material policy changes will be announced', () => {
    render(<Privacy />);
    const services = screen.getByRole('table', {
      name: 'Services and providers',
    });
    expect(within(services).getAllByRole('row')).toHaveLength(7);
    for (const provider of [
      'Hetzner, Germany',
      'Cloudflare',
      'Sparkpost EU',
      'Gravatar',
      'Umami — self-hosted by Trustroots',
      'External Nostr relays',
    ]) {
      expect(
        within(services).getByRole('rowheader', { name: provider }),
      ).toBeInTheDocument();
    }
    expect(
      within(services).getByText('When a Gravatar profile image is loaded'),
    ).toBeInTheDocument();
    expect(screen.getByText(/since at least April 2023/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Cloudflare privacy policy' }),
    ).toHaveAttribute('href', 'https://www.cloudflare.com/privacypolicy/');
    expect(screen.getByText(/more than 8,000 profiles/)).toBeInTheDocument();
    expect(
      screen.queryByText(/current operational use still needs confirmation/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'revision history below' }),
    ).toHaveAttribute('href', '#privacy-revision-history');
    expect(
      screen.getByText(
        /When changes materially affect how we use or share your personal information/,
      ),
    ).toBeInTheDocument();
  });

  it('shows dated policy summaries with GitHub links across the original and current pages', () => {
    render(<Privacy />);
    const history = screen.getByRole('region', { name: 'Revision history' });
    const latestRevision = within(history).getAllByRole('row')[1];
    expect(
      within(latestRevision).getByRole('link', { name: '2026-12-01' }),
    ).toBeInTheDocument();
    expect(latestRevision).toHaveTextContent(
      'Clarified how members can share their Nostr identity and when apps can look up their public key.',
    );
    const previousRevision = within(history).getByRole('row', {
      name: /2026-11-01/,
    });
    expect(previousRevision).toHaveTextContent(
      'Added the service overview, policy change notices, revision history and evolving-risk statement; confirmed Sparkpost EU and optional, very limited Gravatar use; removed outdated Zendesk and research disclosures.',
    );
    expect(previousRevision).toHaveTextContent(
      'Changed account IP storage to keyed hashes while preserving administrator matching and temporary map location lookup.',
    );
    expect(
      within(history).getByRole('table', {
        name: 'Privacy policy revisions, newest first',
      }),
    ).toBeInTheDocument();
    expect(
      within(history).getByRole('link', { name: '2026-11-01' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/Trustroots/trustroots/commits/main/modules/pages/client/components/Privacy.component.tsx?since=2026-10-31&until=2026-11-02',
    );
    expect(
      screen.getByText(
        'We work to protect our community and members’ information as online risks evolve, including automated abuse and misuse of AI.',
      ),
    ).toBeInTheDocument();
    expect(
      within(history).getByRole('link', { name: '2026-10-21' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/Trustroots/trustroots/commit/db3d3090ddf5564243afb0e1462fe3d1affad371',
    );
    expect(
      within(history).getByText(
        'Added the requirement that members must be at least 18 years old.',
      ),
    ).toBeInTheDocument();
    expect(
      within(history).getByRole('link', { name: '2014-11-20' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/Trustroots/trustroots/commit/ab9d6109d22c8b68a53e9a121752090fb87eddb7',
    );
    expect(
      within(history).getByText(
        'Created the privacy page with Google Analytics information and tracking opt-out guidance.',
      ),
    ).toBeInTheDocument();
    expect(
      within(history).getByRole('link', { name: 'May 2020 to September 2026' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/Trustroots/trustroots/commits/main/modules/pages/client/components/Privacy.component.js',
    );
    expect(
      within(history).getByRole('link', { name: 'April 2015 to May 2020' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/Trustroots/trustroots/commits/main/modules/pages/client/views/privacy.client.view.html',
    );
  });

  it('renders privacy policy headings and key links', () => {
    render(<Privacy />);
    expect(
      screen.getByText('You must be 18 years old or older to use Trustroots.'),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Privacy' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Trustroots Privacy Policy' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'First-party analytics' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Page addresses are sent to Umami as templates.*Global Privacy Control or Do Not Track/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Nostr identity' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'External services' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /if your Nostr address is available for public lookup, it also appears on your profile/i,
      ),
    ).toBeVisible();
    for (const link of screen.getAllByRole('link', {
      name: 'Account settings',
    })) {
      expect(link).toHaveAttribute('href', '/profile/edit/account');
    }
    expect(
      screen.queryByRole('link', { name: 'Zendesk privacy policy' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        /managed through Zendesk and stored on Zendesk servers/,
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Research' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Sparkpost/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Google Firebase/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/A keyed hash of the most recent IP address/),
    ).toBeInTheDocument();
  });
});
