import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import SearchCirclesToggle from '@/modules/search/client/components/SearchCirclesToggle.component';
import {
  listMemberships,
  read,
  type MembershipUpdate,
} from '@/modules/tribes/client/api/tribes.api';

const listMembershipsMock = vi.mocked(listMemberships);
const readMock = vi.mocked(read);

function membership(id: string, label: string): MembershipUpdate {
  return { tribe: { _id: id, slug: id, label, count: 2 } };
}

const memberships = [
  membership('cyclists', 'Cyclists'),
  membership('hikers', 'Hikers'),
  {},
];

vi.mock('@/modules/tribes/client/api/tribes.api');
vi.unmock('react-i18next');

beforeAll(async () => {
  await createInstance()
    .use(initReactI18next)
    .init({
      lng: 'en',
      defaultNS: 'search',
      resources: { en: { search: {} } },
    });
});

describe('SearchCirclesToggle', () => {
  const onChange = vi.fn<(tribeIds: string[]) => void>();
  const onMyCirclesChange = vi.fn<(tribeIds: string[]) => void>();
  const props = { onChange, onMyCirclesChange };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the circle catalogue when the joined-circle switch is absent', async () => {
    readMock.mockResolvedValue([
      { _id: 'cyclists', slug: 'cyclists', label: 'Cyclists', count: 2 },
    ]);

    renderWithQueries(
      <SearchCirclesToggle onChange={onChange} selectedTribeIds={['hikers']} />,
    );

    const cyclists = await screen.findByRole('checkbox', { name: 'Cyclists' });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(listMembershipsMock).not.toHaveBeenCalled();

    fireEvent.click(cyclists);
    expect(onChange).toHaveBeenLastCalledWith(['hikers', 'cyclists']);
  });

  it('handles an empty catalogue response', async () => {
    Reflect.apply(readMock.mockResolvedValue, readMock, [null]);

    const { container } = renderWithQueries(
      <SearchCirclesToggle onChange={onChange} selectedTribeIds={[]} />,
    );
    await act(async () => {});

    expect(container).toBeEmptyDOMElement();
  });

  it('only lists joined circles, including when a link selected another circle', async () => {
    listMembershipsMock.mockResolvedValue(memberships);
    readMock.mockResolvedValue([
      { _id: 'other-circle', slug: 'other-circle', label: 'Sailors', count: 2 },
    ]);

    const { rerender } = renderWithQueries(
      <SearchCirclesToggle
        {...props}
        selectedTribeIds={['cyclists', 'other-circle']}
      />,
    );

    const cyclists = await screen.findByRole('checkbox', { name: 'Cyclists' });
    const hikers = screen.getByRole('checkbox', { name: 'Hikers' });
    const allCircles = screen.getByRole('checkbox', {
      name: 'Show only members from my circles',
    });
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(cyclists).toBeChecked();
    expect(hikers).not.toBeChecked();
    expect(allCircles).not.toBeChecked();
    expect(cyclists.nextElementSibling).toHaveClass('toggle');

    fireEvent.click(hikers);
    expect(onChange).toHaveBeenLastCalledWith([
      'cyclists',
      'other-circle',
      'hikers',
    ]);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Remove circle filter for Sailors',
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith(['cyclists']);
    fireEvent.click(allCircles);
    expect(onMyCirclesChange).toHaveBeenLastCalledWith(['cyclists', 'hikers']);

    rerender(
      <SearchCirclesToggle
        {...props}
        selectedTribeIds={['cyclists', 'hikers']}
      />,
    );
    expect(allCircles).toBeChecked();
    fireEvent.click(hikers);
    expect(onChange).toHaveBeenLastCalledWith(['cyclists']);
  });

  it('lets members remove an active filter when its circle name cannot load', async () => {
    listMembershipsMock.mockResolvedValue(memberships);
    readMock.mockRejectedValue(new Error('network'));
    renderWithQueries(
      <SearchCirclesToggle {...props} selectedTribeIds={['missing']} />,
    );

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Remove circle filter for an unavailable circle',
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('handles an empty catalogue response for an unjoined circle', async () => {
    listMembershipsMock.mockResolvedValue(memberships);
    Reflect.apply(readMock.mockResolvedValue, readMock, [null]);
    renderWithQueries(
      <SearchCirclesToggle {...props} selectedTribeIds={['missing']} />,
    );

    expect(
      await screen.findByRole('button', {
        name: 'Remove circle filter for an unavailable circle',
      }),
    ).toBeInTheDocument();
  });

  it('ignores catalogue responses after unmounting', async () => {
    listMembershipsMock.mockResolvedValue(memberships);
    let resolveCatalogue!: (data: Awaited<ReturnType<typeof read>>) => void;
    readMock.mockReturnValue(
      new Promise(resolve => {
        resolveCatalogue = resolve;
      }),
    );
    const { unmount } = renderWithQueries(
      <SearchCirclesToggle {...props} selectedTribeIds={['missing']} />,
    );
    await screen.findByRole('button', {
      name: 'Remove circle filter for an unavailable circle',
    });

    unmount();
    await act(async () => resolveCatalogue([]));
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([[[]], [null]])(
    'prompts members to join when there are no memberships (%j)',
    async response => {
      Reflect.apply(
        listMembershipsMock.mockResolvedValue,
        listMembershipsMock,
        [response],
      );

      renderWithQueries(
        <SearchCirclesToggle {...props} selectedTribeIds={[]} />,
      );

      expect(
        await screen.findByRole('link', {
          name: /join circles to find similar members/i,
        }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    },
  );

  it('keeps circle choices hidden while loading and after a membership error', async () => {
    let rejectMemberships!: (error: Error) => void;
    listMembershipsMock.mockReturnValue(
      new Promise((_, reject) => {
        rejectMemberships = reject;
      }),
    );

    const { container } = renderWithQueries(
      <SearchCirclesToggle {...props} selectedTribeIds={[]} />,
    );
    expect(container).toBeEmptyDOMElement();

    await act(async () => rejectMemberships(new Error('network')));
    expect(container).toBeEmptyDOMElement();
  });

  it('ignores membership responses after unmounting', async () => {
    let resolveMemberships!: (data: MembershipUpdate[]) => void;
    listMembershipsMock.mockReturnValue(
      new Promise(resolve => {
        resolveMemberships = resolve;
      }),
    );

    const { unmount } = renderWithQueries(
      <SearchCirclesToggle {...props} selectedTribeIds={[]} />,
    );
    unmount();
    await act(async () => resolveMemberships(memberships));

    expect(onChange).not.toHaveBeenCalled();
    expect(onMyCirclesChange).not.toHaveBeenCalled();
  });
});
