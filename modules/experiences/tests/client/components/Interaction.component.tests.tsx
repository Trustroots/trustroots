import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Interaction from '@/modules/experiences/client/components/create-experience/Interaction';

describe('<Interaction />', () => {
  it('asks for an explicit answer before showing the hosting options', () => {
    const onChange = vi.fn();
    render(
      <Interaction
        interactions={{ met: null, host: false, guest: false }}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole('radio', { name: 'Yes' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'No' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    expect(onChange).toHaveBeenLastCalledWith({
      met: true,
      host: false,
      guest: false,
    });
  });

  it('records a No answer and clears the hosting answers', () => {
    const onChange = vi.fn();
    render(
      <Interaction
        interactions={{ met: true, host: false, guest: true }}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'They hosted me' }),
    ).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I hosted them' }));
    expect(onChange).toHaveBeenLastCalledWith({
      met: true,
      host: true,
      guest: true,
    });
    fireEvent.click(screen.getByRole('radio', { name: 'No' }));
    expect(onChange).toHaveBeenLastCalledWith({
      met: false,
      host: false,
      guest: false,
    });
  });
});
