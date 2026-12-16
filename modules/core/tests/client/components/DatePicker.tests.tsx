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
          todayLabel="Today"
          locale="en"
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
        todayLabel="Today"
        locale="en"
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

  it.each([
    ['2028-2-8 15:45', '15:45'],
    ['2028-02-28T15:45', '15:45'],
    ['2028-02-28 1', '00:00'],
    ['2028-02-28 24:60', '00:00'],
  ])('repairs %s when selecting today in UTC', async (value, time) => {
    const onChange = vi.fn();
    render(
      <DatePicker
        value={value}
        onChange={onChange}
        format="yyyy-mm-dd hh:mm"
        calendarLabel="Choose date"
        clearLabel="Clear date"
        todayLabel="Today"
        locale="en"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Today' }));
    expect(onChange).toHaveBeenCalledWith(
      new Date().toISOString().slice(0, 10) + ' ' + time,
    );
  });

  it('limits extreme years while keeping the entered value editable', async () => {
    const onChange = vi.fn();
    render(
      <DatePicker
        value="31-12-9999"
        onChange={onChange}
        format="dd-mm-yyyy"
        calendarLabel="Datum"
        clearLabel="Löschen"
        todayLabel="Heute"
        locale="de_DE"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datum' }));
    expect(
      await screen.findByRole('option', { name: 'Dezember' }),
    ).toBeVisible();
    expect(screen.queryByRole('option', { name: '9999' })).toBeNull();
    expect(screen.getByRole('option', { name: '9998' })).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Heute' }));
    const local = new Date();
    expect(onChange).toHaveBeenCalledWith(
      [local.getDate(), local.getMonth() + 1, local.getFullYear()]
        .map(n => String(n).padStart(2, '0'))
        .join('-'),
    );
  });

  it('inserts separators as digits are appended and allows backspacing', () => {
    const onChange = vi.fn();
    const field = (value: string) => (
      <DatePicker
        value={value}
        onChange={onChange}
        format="yyyy-mm-dd hh:mm"
        calendarLabel="Choose date"
        clearLabel="Clear date"
        todayLabel="Today"
        locale="en"
      />
    );
    const { rerender } = render(field('2028'));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '20280' } });
    expect(onChange).toHaveBeenLastCalledWith('2028-0');
    rerender(field('2028-0'));
    fireEvent.change(input, { target: { value: '2028-' } });
    expect(onChange).toHaveBeenLastCalledWith('2028-');
    fireEvent.change(input, { target: { value: '202802281545' } });
    expect(onChange).toHaveBeenLastCalledWith('2028-02-28 15:45');
    fireEvent.change(input, {
      target: { value: '2027-02-28 15:45', selectionStart: 4 },
    });
    expect(onChange).toHaveBeenLastCalledWith('2027-02-28 15:45');
  });

  it('can clear an invalid date even with a malformed language preference', async () => {
    const onChange = vi.fn();
    render(
      <DatePicker
        value="31-02-2028"
        onChange={onChange}
        format="dd-mm-yyyy"
        calendarLabel="Choose date"
        clearLabel="Clear date"
        todayLabel="Today"
        locale="invalid--locale"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose date' }));
    fireEvent.click(await screen.findByText('Clear date'));
    expect(onChange).toHaveBeenCalledWith('');
  });
});
