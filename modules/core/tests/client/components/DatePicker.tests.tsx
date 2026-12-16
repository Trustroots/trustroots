import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DatePicker } from '@trustroots/ui/DatePicker';

describe('DatePicker', () => {
  it.each([
    ['dd-mm-yyyy', '28022028', '28-02-2028', '29-02-2028'],
    ['yyyy-mm-dd', '20280228', '2028-02-28', '2028-02-29'],
    [
      'yyyy-mm-dd hh:mm',
      '2028-02-28 15:45',
      '2028-02-28 15:45',
      '2028-02-29 15:45',
    ],
    ['yyyy-mm-dd hh:mm', '2028-02-28', '2028-02-28', '2028-02-29 00:00'],
  ] as const)(
    'supports %s typing and calendar selection with %s',
    async (format, typed, value, expected) => {
      const onChange = vi.fn();
      const picker = (entry: string) => (
        <DatePicker
          value={entry}
          onChange={onChange}
          format={format}
          calendarLabel="Choose date"
          clearLabel="Clear date"
          min="2028-02-20"
          max="2028-02-29"
        />
      );
      const { rerender } = render(picker(''));
      const field = screen.getByRole('textbox');

      fireEvent.change(field, { target: { value: typed } });
      expect(onChange).toHaveBeenLastCalledWith(value);
      rerender(picker(value));
      fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
      fireEvent.click(await screen.findByText('29'));
      expect(onChange).toHaveBeenLastCalledWith(expected);
    },
  );

  it('jumps to a month in another year without changing the date until selection', async () => {
    const onChange = vi.fn();
    render(
      <DatePicker
        value="2026-01-31 16:25"
        onChange={onChange}
        format="yyyy-mm-dd hh:mm"
        calendarLabel="Choose date"
        clearLabel="Clear date"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
    const year = await screen.findByRole('combobox', { name: /year/i });
    const target = screen.getByRole<HTMLOptionElement>('option', {
      name: '2028',
    });
    fireEvent.change(year, { target: { value: target.value } });
    fireEvent.change(screen.getByRole('combobox', { name: /month/i }), {
      target: { value: '2' },
    });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('29'));
    expect(onChange).toHaveBeenCalledWith('2028-02-29 16:25');
  });

  it('can clear an invalid date', async () => {
    const onChange = vi.fn();
    render(
      <DatePicker
        value="31-02-2028"
        onChange={onChange}
        format="dd-mm-yyyy"
        calendarLabel="Choose date"
        clearLabel="Clear date"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
    fireEvent.click(await screen.findByText('Clear date'));
    expect(onChange).toHaveBeenCalledWith('');
  });
});
