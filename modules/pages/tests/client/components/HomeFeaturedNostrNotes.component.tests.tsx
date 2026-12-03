import React from 'react';
import { act, screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import '@/config/client/i18n';
import http from '@trustroots/core/http-client';
import HomeFeaturedNostrNotes from '@/modules/pages/client/components/HomeFeaturedNostrNotes.component';

afterEach(() => vi.restoreAllMocks());

it('links safe Markdown and displays the author username as plain text', async () => {
  const note = {
    id: 'cd'.repeat(32),
    content: [
      '<b>Fictional announcement</b>',
      '[Details](https://example.test/details)',
      '[Get involved]\\(https\\://example\\.test/volunteering)',
      '[Unsupported](javascript:ignored)',
      '[Invalid](https://%)',
      '![Image](https://example.test/image)',
    ].join('\n'),
    npub: 'npub1example',
    authorUsername: 'fictionalauthor',
    publishedAt: '2026-11-01T12:00:00.000Z',
  };
  const get = vi.spyOn(http, 'get').mockResolvedValue({ data: [note] });
  const { container } = renderWithQueries(<HomeFeaturedNostrNotes />);
  expect(
    await screen.findByRole('heading', { name: 'Trustroots updates' }),
  ).toBeVisible();
  expect(screen.getByRole('article')).toHaveTextContent(
    '<b>Fictional announcement</b>',
  );
  expect(container.querySelector('article b')).toBeNull();
  expect(screen.getByRole('article')).toHaveTextContent(
    'fictionalauthor · 2026-11-01',
  );
  expect(screen.getByRole('article')).not.toHaveTextContent(note.npub);
  expect(screen.getByText('2026-11-01')).toHaveAttribute(
    'datetime',
    note.publishedAt,
  );
  expect(screen.getByRole('link', { name: 'Details' })).toHaveAttribute(
    'href',
    'https://example.test/details',
  );
  expect(screen.getByRole('link', { name: 'Get involved' })).toHaveAttribute(
    'href',
    'https://example.test/volunteering',
  );
  expect(screen.getByRole('article')).toHaveTextContent(
    '[Unsupported](javascript:ignored)',
  );
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(get).toHaveBeenCalledWith('/api/nostr/featured-notes', {
    signal: expect.any(AbortSignal),
  });
});

it('cancels the request when unmounted before it settles', () => {
  const get = vi.spyOn(http, 'get').mockReturnValue(new Promise(() => {}));
  const { unmount } = renderWithQueries(<HomeFeaturedNostrNotes />);
  const { signal } = get.mock.calls[0][1]!;
  unmount();
  expect(signal?.aborted).toBe(true);
});

it('shows only the date when the author has no public username', async () => {
  const note = {
    id: 'ab'.repeat(32),
    content: 'An update from an unlinked author.',
    npub: 'npub1unlinked',
    publishedAt: '2026-11-01T12:00:00.000Z',
  };
  renderWithQueries(<HomeFeaturedNostrNotes initialNotes={[note]} />);

  expect(await screen.findByRole('article')).toHaveTextContent(
    /An update from an unlinked author\.\s*2026-11-01$/,
  );
  expect(
    screen.getByRole('region', { name: 'Trustroots updates' }),
  ).toHaveClass('home-updates');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('omits the section if the notes cannot be loaded', async () => {
  vi.spyOn(http, 'get').mockRejectedValue(new Error('Offline'));
  const { container } = renderWithQueries(<HomeFeaturedNostrNotes />);
  await act(async () => {});
  expect(container).toBeEmptyDOMElement();
});
