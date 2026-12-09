import React from 'react';
import { AxiosError } from 'axios';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import AdminCircles from '@/modules/admin/client/components/AdminCircles.component';
import { getCircles, saveCircle } from '@/modules/admin/client/api/circles.api';
import { getUserByUsername } from '@/modules/admin/client/api/users.api';

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);
vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);

vi.mock('@/modules/admin/client/api/circles.api');
vi.mock('@/modules/admin/client/api/users.api');

const getCirclesMock = vi.mocked(getCircles);
const saveCircleMock = vi.mocked(saveCircle);
const getUserByUsernameMock = vi.mocked(getUserByUsername);

function visit(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

beforeEach(() => window.history.replaceState({}, '', '/admin/circles'));

type CircleFixture = {
  _id?: string;
  label: string;
  count?: number;
  public: boolean;
  image?: boolean;
  slug?: string;
  color?: string;
  description?: string;
  attribution?: string;
  attribution_url?: string;
};

describe('<AdminCircles />', () => {
  beforeEach(() => {
    getUserByUsernameMock.mockClear();
    getCirclesMock.mockResolvedValue([
      {
        _id: 'circle-id',
        label: 'Hikers',
        count: 4,
        public: true,
        image: false,
      },
    ] as CircleFixture[]);
    saveCircleMock.mockResolvedValue({
      _id: 'circle-id',
      label: 'Hikers',
      count: 4,
      public: true,
      image: false,
    } as CircleFixture);
  });

  it('looks up organisers and reports unknown and duplicate usernames', async () => {
    const member = {
      _id: 'member-1',
      username: 'sample-member',
      displayName: 'Sample Member',
    };
    getUserByUsernameMock
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce({ profile: member })
      .mockResolvedValueOnce({ profile: member });
    render(<AdminCircles />);
    await screen.findByRole('button', { name: 'Hikers' });
    const input = screen.getByLabelText('Organiser username');
    const add = screen.getByRole('button', { name: 'Add organiser' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(getUserByUsernameMock).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'unknown' } });
    fireEvent.keyDown(input, { key: 'Space' });
    expect(getUserByUsernameMock).not.toHaveBeenCalled();
    fireEvent.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No member found with that username.',
    );
    fireEvent.change(input, { target: { value: ' Sample-Member ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const remove = await screen.findByRole('button', {
      name: 'Remove Sample Member',
    });
    expect(screen.getByRole('link', { name: /Sample Member/ })).toHaveAttribute(
      'href',
      '/profile/sample-member',
    );
    expect(getUserByUsernameMock).toHaveBeenLastCalledWith(
      'sample-member',
      expect.any(AbortSignal),
    );
    fireEvent.change(input, { target: { value: member.username } });
    fireEvent.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This member is already listed.',
    );
    fireEvent.click(remove);
    expect(remove).not.toBeInTheDocument();
  });

  it.each([
    [
      Object.assign(new AxiosError('Unknown member'), {
        response: { status: 404 },
      }),
      'No member found with that username.',
    ],
    [new AxiosError('Network failure'), 'Could not look up the member.'],
    [new Error('Lookup failure'), 'Could not look up the member.'],
  ])('reports lookup errors to administrators (%s)', async (error, message) => {
    getUserByUsernameMock.mockRejectedValueOnce(error);
    render(<AdminCircles />);
    await screen.findByRole('button', { name: 'Hikers' });
    fireEvent.change(screen.getByLabelText('Organiser username'), {
      target: { value: 'sample-member' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add organiser' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it.each([false, true])(
    'ignores a lookup that finishes after switching circles (failure: %s)',
    async fails => {
      const member = { _id: 'member-1', username: 'sample-member' };
      let complete: () => void = () => undefined;
      getUserByUsernameMock.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          complete = () => {
            if (fails) reject(new Error('Lookup cancelled'));
            else resolve({ profile: member });
          };
        }),
      );
      render(<AdminCircles />);
      const circle = await screen.findByRole('button', { name: 'Hikers' });
      fireEvent.change(screen.getByLabelText('Organiser username'), {
        target: { value: member.username },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add organiser' }));
      const [, signal] = getUserByUsernameMock.mock.calls[0];
      fireEvent.click(circle);
      expect(signal?.aborted).toBe(true);
      await act(async () => {
        complete();
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Remove sample-member' }),
      ).not.toBeInTheDocument();
    },
  );

  it('labels organisers using their username when the display name is absent', async () => {
    getCirclesMock.mockResolvedValueOnce([
      {
        label: 'Hikers',
        public: true,
        organisers: [
          { _id: 'member-1', username: 'sample-member' },
          { _id: 'deleted-member' },
        ],
      },
    ]);
    render(<AdminCircles />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hikers' }));
    expect(
      screen.getByRole('button', { name: 'Remove sample-member' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Remove Deleted member' }),
    ).toBeVisible();
  });

  it('loads circles and lets an administrator edit one', async () => {
    render(<AdminCircles />);
    expect(
      await screen.findByRole('button', { name: /hikers/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /hikers/i }));
    expect(screen.getByLabelText('Name')).toHaveValue('Hikers');
  });

  it('submits a new circle', async () => {
    render(<AdminCircles />);
    fireEvent.click(screen.getByRole('button', { name: 'New circle' }));
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Cyclists' },
    });
    fireEvent.submit(
      screen.getByRole('button', { name: 'Create circle' }).closest('form')!,
    );
    await waitFor(() => expect(saveCircleMock).toHaveBeenCalled());
    expect((saveCircleMock.mock.calls[0][0] as CircleFixture).label).toBe(
      'Cyclists',
    );
  });
});

describe('circle editor navigation and preview', () => {
  const selected = {
    _id: 'walkers-id',
    slug: 'walkers',
    label: 'Walkers',
    public: true,
  };
  beforeEach(() => {
    vi.clearAllMocks();
    getCirclesMock.mockResolvedValue([selected]);
  });

  it.each([false, true])(
    'ignores catalogue completion after unmount (failure: %s)',
    async fails => {
      let complete: () => void = () => undefined;
      getCirclesMock.mockReturnValue(
        new Promise((resolve, reject) => {
          complete = () =>
            fails ? reject(new Error('Unavailable')) : resolve([selected]);
        }),
      );
      visit('/admin/circles/walkers');
      const { unmount } = render(<AdminCircles />);
      unmount();
      await act(async () => {
        complete();
      });
    },
  );

  it('keeps the form empty when Back lands before the selected slug renders', async () => {
    render(<AdminCircles />);
    const walkers = await screen.findByRole('button', { name: 'Walkers' });
    act(() => {
      fireEvent.click(walkers);
      window.history.replaceState({}, '', '/admin/circles');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByLabelText('Name')).toHaveValue('');
  });

  it('loads a slug directly, links to its public page and returns to a new circle', async () => {
    visit('/admin/circles/walkers');
    render(<AdminCircles />);
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveValue('Walkers'),
    );
    expect(screen.getByRole('link', { name: 'View circle' })).toHaveAttribute(
      'href',
      '/circles/walkers',
    );
    fireEvent.click(screen.getByRole('button', { name: 'New circle' }));
    expect(window.location.pathname).toBe('/admin/circles');
    fireEvent.click(await screen.findByRole('button', { name: 'Walkers' }));
    expect(window.location.pathname).toBe('/admin/circles/walkers');
    act(() => visit('/admin/circles/missing'));
    expect(await screen.findByText('Circle not found.')).toBeVisible();
    expect(screen.getByLabelText('Name')).toHaveValue('');
  });

  it('previews safe links and formatting while editing', async () => {
    render(<AdminCircles />);
    await screen.findByRole('button', { name: 'Walkers' });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: {
        value:
          '<p><strong>Walk together</strong> <a href="https://example.org/walks">Routes</a><script>bad()</script><a href="javascript:bad()">Bad link</a></p>',
      },
    });
    const preview = screen.getByRole('region', { name: 'Description preview' });
    expect(within(preview).getByText('Walk together').tagName).toBe('STRONG');
    expect(
      within(preview).getByRole('link', { name: 'Routes' }),
    ).toHaveAttribute('href', 'https://example.org/walks');
    expect(within(preview).getByText('Bad link')).not.toHaveAttribute('href');
    expect(preview.querySelector('script')).toBeNull();
  });

  it('navigates to the created circle after saving', async () => {
    saveCircleMock.mockResolvedValue(selected);
    render(<AdminCircles />);
    await screen.findByRole('button', { name: 'Walkers' });
    fireEvent.submit(
      screen.getByRole('button', { name: 'Create circle' }).closest('form')!,
    );
    await waitFor(() =>
      expect(window.location.pathname).toBe('/admin/circles/walkers'),
    );
  });

  it('queues newer edits behind an in-progress save', async () => {
    const circle = { ...selected, color: '345d5c' };
    getCirclesMock.mockResolvedValue([circle]);
    let finishFirstSave: (result: CircleFixture) => void = () => undefined;
    saveCircleMock
      .mockReturnValueOnce(new Promise(resolve => (finishFirstSave = resolve)))
      .mockResolvedValueOnce({ ...circle, description: 'Latest description' });
    visit('/admin/circles/walkers');
    render(<AdminCircles />);
    await screen.findByDisplayValue('Walkers');
    const description = screen.getByLabelText('Description');
    fireEvent.change(description, { target: { value: 'First description' } });
    await waitFor(() => expect(saveCircleMock).toHaveBeenCalledTimes(1));
    fireEvent.change(description, { target: { value: 'Latest description' } });
    await act(async () => {
      finishFirstSave({ ...circle, description: 'First description' });
    });
    expect(description).toHaveValue('Latest description');
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    await screen.findByText('Circle saved.');
    expect(saveCircleMock.mock.calls).toEqual([
      [{ ...circle, description: 'First description' }, null],
      [{ ...circle, description: 'Latest description' }, null],
    ]);
  });

  it.each([false, true])(
    'ignores a save that finishes after changing circles (failure: %s)',
    async fails => {
      const circle = { ...selected, color: '345d5c' };
      const otherCircle = {
        ...circle,
        _id: 'runners-id',
        slug: 'runners',
        label: 'Runners',
      };
      getCirclesMock.mockResolvedValue([circle, otherCircle]);
      let finishSave = () => {};
      saveCircleMock.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          finishSave = () => {
            if (fails) reject(new Error('Unavailable'));
            else resolve({ ...circle, description: 'A saved description' });
          };
        }),
      );
      visit('/admin/circles/walkers');
      render(<AdminCircles />);
      await screen.findByDisplayValue('Walkers');
      fireEvent.change(screen.getByLabelText('Description'), {
        target: { value: 'A saved description' },
      });
      const leave = new Event('beforeunload', { cancelable: true });
      expect(window.dispatchEvent(leave)).toBe(false);
      await waitFor(() => expect(saveCircleMock).toHaveBeenCalledOnce());

      act(() => visit('/admin/circles/runners'));
      await screen.findByDisplayValue('Runners');
      await act(async () => {
        finishSave();
      });
      expect(screen.getByLabelText('Description')).toHaveValue('');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    },
  );

  it('waits for valid edits and retains a failed save for retry', async () => {
    const circle = { ...selected, color: '345d5c' };
    getCirclesMock.mockResolvedValue([
      circle,
      { ...circle, _id: 'runners-id', slug: 'runners', label: 'Runners' },
    ]);
    saveCircleMock
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ ...circle, label: 'Trail Walkers' });
    visit('/admin/circles/walkers');
    render(<AdminCircles />);
    const name = await screen.findByDisplayValue('Walkers');
    fireEvent.change(name, { target: { value: ' ' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Changes are unsaved',
    );
    expect(saveCircleMock).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: 'Trail Walkers' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save circle.',
    );
    expect(name).toHaveValue('Trail Walkers');
    fireEvent.click(screen.getByRole('button', { name: 'Retry saving' }));
    await screen.findByText('Circle saved.');
    expect(saveCircleMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Trail Walkers' })).toBeVisible();
  });
});

describe('circle form feedback and fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCirclesMock.mockResolvedValue([]);
  });

  it('reports catalogue loading errors', async () => {
    getCirclesMock.mockRejectedValueOnce(new Error('Unavailable'));
    render(<AdminCircles />);
    expect(await screen.findByText('Could not load circles.')).toBeVisible();
  });

  it('edits visibility, optional metadata and the image', async () => {
    const circle: CircleFixture = {
      _id: 'circle-hidden',
      label: 'Walkers',
      public: false,
      image: true,
      slug: 'walkers',
      color: '345d5c',
      description: 'A circle',
      attribution: 'Example artist',
      attribution_url: 'https://example.org',
    };
    getCirclesMock.mockResolvedValue([circle]);
    const saved = {
      ...circle,
      public: true,
      description: 'Updated circle',
      modified: '2026-10-19T12:00:00.000Z',
    };
    saveCircleMock.mockResolvedValue(saved);
    visit('/admin/circles/walkers');
    render(<AdminCircles />);
    expect(await screen.findByAltText('Current circle')).toHaveAttribute(
      'src',
      '/uploads-circle/walkers/120x120.jpg',
    );
    fireEvent.click(screen.getByLabelText('Public'));
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Updated circle' },
    });
    // Clearing the file input exercises the empty-files branch.
    fireEvent.change(screen.getByLabelText('Image'), {
      target: { files: [] },
    });
    const image = new File(['image'], 'circle.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Image'), {
      target: { files: [image] },
    });
    expect(
      screen.queryByRole('button', { name: 'Create circle' }),
    ).not.toBeInTheDocument();
    expect(await screen.findByText('Circle saved.')).toBeVisible();
    expect(saveCircleMock).toHaveBeenCalledWith(
      { ...circle, public: true, description: 'Updated circle' },
      image,
    );
    expect(screen.getByAltText('Current circle')).toHaveAttribute(
      'src',
      `/uploads-circle/walkers/120x120.jpg?v=${new Date(
        saved.modified,
      ).getTime()}`,
    );
    expect(screen.getByLabelText('Image')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'New circle' }));
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''));
    expect(screen.queryByText('Circle saved.')).not.toBeInTheDocument();
    expect(screen.queryByAltText('Current circle')).not.toBeInTheDocument();
  });

  it.each([
    [new Error('Unavailable'), 'Could not save circle.'],
    [{ response: {} }, 'Could not save circle.'],
    [{ response: { data: {} } }, 'Could not save circle.'],
    [
      { response: { data: { message: 'Name already exists.' } } },
      'Name already exists.',
    ],
  ])('reports save errors (%#)', async (error, message) => {
    saveCircleMock.mockRejectedValueOnce(error);
    render(<AdminCircles />);
    fireEvent.submit(
      screen.getByRole('button', { name: 'Create circle' }).closest('form')!,
    );
    expect(await screen.findByText(message)).toBeVisible();
  });

  it('ignores a second submit while a save is in progress', async () => {
    let resolveSave: (circle: CircleFixture) => void = () => undefined;
    saveCircleMock.mockReturnValue(
      new Promise(resolve => {
        resolveSave = resolve;
      }),
    );
    render(<AdminCircles />);
    const form = screen
      .getByRole('button', { name: 'Create circle' })
      .closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(saveCircleMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    resolveSave({ label: 'Cyclists', public: true });
    expect(await screen.findByText('Circle saved.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create circle' })).toBeEnabled();
  });

  it('handles the creation response after the editor unmounts', async () => {
    let finishSave: (result: CircleFixture) => void = () => undefined;
    saveCircleMock.mockReturnValueOnce(
      new Promise(resolve => {
        finishSave = resolve;
      }),
    );
    const { unmount } = render(<AdminCircles />);
    fireEvent.submit(
      screen.getByRole('button', { name: 'Create circle' }).closest('form')!,
    );
    unmount();
    await act(async () => {
      finishSave({ label: 'Walkers', public: true });
    });
    expect(saveCircleMock).toHaveBeenCalledOnce();
  });

  it('keeps the saved circle when the catalogue cannot be reloaded', async () => {
    getCirclesMock
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('Unavailable'));
    saveCircleMock.mockResolvedValue({ label: 'Cyclists', public: true });
    render(<AdminCircles />);
    fireEvent.submit(
      screen.getByRole('button', { name: 'Create circle' }).closest('form')!,
    );
    expect(await screen.findByText('Circle saved.')).toBeVisible();
    expect(
      screen.getByText(
        'Circle saved, but the catalogue could not be reloaded.',
      ),
    ).toBeVisible();
  });

  it('warns when a colour hides white labels', () => {
    render(<AdminCircles />);
    const colour = screen.getByLabelText('Colour');
    fireEvent.change(colour, { target: { value: 'zzzzzz' } });
    expect(
      screen.queryByText('White labels will be hard to read on this colour.'),
    ).not.toBeInTheDocument();
    fireEvent.change(colour, { target: { value: '000000' } });
    expect(
      screen.queryByText('White labels will be hard to read on this colour.'),
    ).not.toBeInTheDocument();
    fireEvent.change(colour, { target: { value: 'ffffff' } });
    expect(
      screen.getByText('White labels will be hard to read on this colour.'),
    ).toBeVisible();
  });
});

describe('circle catalogue table', () => {
  beforeEach(() => {
    getCirclesMock.mockResolvedValue([
      {
        _id: 'a',
        label: 'Alpine Walkers',
        slug: 'alpine-walkers',
        public: true,
        count: 12,
        description: 'Woodland walks',
        image: true,
        modified: '2026-10-21T12:00:00Z',
      },
      {
        _id: 'b',
        label: 'Book Club',
        public: false,
        count: 3,
        description: 'Shared reading',
      },
      { _id: 'c', label: 'Coastal Makers', public: true },
    ]);
  });

  function names() {
    return within(screen.getByRole('table', { name: 'Circles' }))
      .getAllByRole('row')
      .slice(1)
      .map(row => within(row).getByRole('button').textContent);
  }

  it('shows thumbnails, descriptions, hidden status and numeric counts', async () => {
    render(<AdminCircles />);
    const row = (
      await screen.findByRole('button', { name: 'Alpine Walkers' })
    ).closest('tr')!;
    expect(row.querySelector('img')).toHaveAttribute(
      'src',
      '/uploads-circle/alpine-walkers/120x120.jpg?v=1792584000000',
    );
    expect(within(row).getByText('Woodland walks')).toBeInTheDocument();
    expect(within(row).getByText('12', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('12 members')).not.toBeInTheDocument();
    const hidden = screen
      .getByRole('button', { name: /Book Club/ })
      .closest('tr')!;
    expect(within(hidden).getByText('Hidden')).toBeInTheDocument();
    expect(within(hidden).getByText('3', { exact: true })).toBeInTheDocument();
    const missing = screen
      .getByRole('button', { name: 'Coastal Makers' })
      .closest('tr')!;
    expect(missing.querySelector('img')).not.toBeInTheDocument();
    expect(within(missing).getByText('—')).toBeInTheDocument();
    expect(within(missing).getByText('0')).toBeInTheDocument();
  });

  it('sorts every data column in both directions without changing the selected circle', async () => {
    render(<AdminCircles />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Alpine Walkers' }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveValue('Alpine Walkers'),
    );
    expect(names()).toEqual([
      'Alpine Walkers',
      'Book ClubHidden',
      'Coastal Makers',
    ]);
    const nameHeader = screen.getByRole('columnheader', { name: 'Name' });
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(within(nameHeader).getByRole('button'));
    expect(names()).toEqual([
      'Coastal Makers',
      'Book ClubHidden',
      'Alpine Walkers',
    ]);
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(screen.getByRole('button', { name: 'Members' }));
    expect(names()).toEqual([
      'Coastal Makers',
      'Book ClubHidden',
      'Alpine Walkers',
    ]);
    expect(nameHeader).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(screen.getByRole('button', { name: 'Members' }));
    expect(names()).toEqual([
      'Alpine Walkers',
      'Book ClubHidden',
      'Coastal Makers',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Description' }));
    expect(names()).toEqual([
      'Coastal Makers',
      'Book ClubHidden',
      'Alpine Walkers',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Description' }));
    expect(names()).toEqual([
      'Alpine Walkers',
      'Book ClubHidden',
      'Coastal Makers',
    ]);
    expect(screen.getByLabelText('Name')).toHaveValue('Alpine Walkers');
    expect(
      screen.getByRole('button', { name: 'Alpine Walkers' }).closest('tr'),
    ).toHaveClass('active');
  });

  it('uses the name as a stable tie breaker when sort metadata is missing', async () => {
    getCirclesMock.mockResolvedValueOnce([
      { _id: 'z', label: 'Zulu', public: true },
      { _id: 'b', label: 'Bravo', public: true },
      { _id: 'a', label: 'Alpha', public: true },
    ] as CircleFixture[]);
    render(<AdminCircles />);

    await screen.findByRole('button', { name: 'Zulu' });
    fireEvent.click(screen.getByRole('button', { name: 'Description' }));
    expect(names()).toEqual(['Alpha', 'Bravo', 'Zulu']);
    fireEvent.click(screen.getByRole('button', { name: 'Members' }));
    expect(names()).toEqual(['Alpha', 'Bravo', 'Zulu']);
  });
});
