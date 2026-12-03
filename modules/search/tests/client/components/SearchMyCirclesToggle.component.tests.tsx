import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import SearchMyCirclesToggle from '@/modules/search/client/components/SearchMyCirclesToggle.component';

describe('SearchMyCirclesToggle', () => {
  const onChange = vi.fn<(tribeIds: string[]) => void>();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prompts members without circles to join circles', () => {
    render(
      <SearchMyCirclesToggle
        onChange={onChange}
        selectedTribeIds={[]}
        userTribeIds={[]}
      />,
    );

    expect(
      screen.getByRole('link', {
        name: /join circles to find similar members/i,
      }),
    ).toHaveAttribute('href', '/circles');
  });

  it('selects or clears all joined circles and reflects the current selection', () => {
    const userTribeIds = ['cyclists', 'hikers'];
    const { rerender } = render(
      <SearchMyCirclesToggle
        onChange={onChange}
        selectedTribeIds={['cyclists', 'other-circle']}
        userTribeIds={userTribeIds}
      />,
    );

    const toggle = screen.getByRole('checkbox', {
      name: 'Show only members from my circles',
    });
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(userTribeIds);

    rerender(
      <SearchMyCirclesToggle
        onChange={onChange}
        selectedTribeIds={['hikers', 'cyclists']}
        userTribeIds={userTribeIds}
      />,
    );
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith([]);

    rerender(
      <SearchMyCirclesToggle
        onChange={onChange}
        selectedTribeIds={['cyclists']}
        userTribeIds={userTribeIds}
      />,
    );
    expect(toggle).not.toBeChecked();
  });

  it('uses singular copy when the member belongs to one circle', () => {
    render(
      <SearchMyCirclesToggle
        onChange={onChange}
        selectedTribeIds={[]}
        userTribeIds={['cyclists']}
      />,
    );

    expect(
      screen.getByRole('checkbox', {
        name: 'Show only members from my circle',
      }),
    ).toBeInTheDocument();
  });
});
