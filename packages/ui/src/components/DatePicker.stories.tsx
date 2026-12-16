import React, { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, screen, userEvent } from 'storybook/test';
import { DatePicker } from './DatePicker';

function Example(props: React.ComponentProps<typeof DatePicker>) {
  const [value, setValue] = useState(props.value);
  return (
    <div className="tw:max-w-xs">
      <label htmlFor="example-date">Date</label>
      <DatePicker
        {...props}
        id="example-date"
        value={value}
        onChange={setValue}
      />
    </div>
  );
}
const meta = {
  component: DatePicker,
  args: {
    calendarLabel: 'Choose date',
    clearLabel: 'Clear date',
    todayLabel: 'Today',
    locale: 'en',
    value: '28-02-2028',
    onChange: () => {},
    format: 'dd-mm-yyyy',
  },
  render: args => <Example {...args} />,
} satisfies Meta<typeof DatePicker>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Arrival: Story = {
  play: async ({ canvas }) => {
    const field = canvas.getByRole('textbox');
    await userEvent.click(canvas.getByRole('button', { name: 'Choose date' }));
    await userEvent.click(await screen.findByText('29'));
    await expect(field).toHaveValue('29-02-2028');
    await userEvent.click(canvas.getByRole('button', { name: 'Choose date' }));
    await userEvent.click(await screen.findByText('Clear date'));
    await expect(field).toHaveValue('');
    await userEvent.type(field, '01032028');
    await expect(field).toHaveValue('01-03-2028');
  },
};
export const Expiry: Story = {
  args: {
    format: 'yyyy-mm-dd',
    fieldSize: 'lg',
    value: '2028-02-25',
    min: '2028-02-23',
    max: '2028-02-29',
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Choose date' }));
    await expect(
      await screen.findByRole('option', { name: 'January' }),
    ).toBeDisabled();
    await expect(screen.getByRole('option', { name: 'March' })).toBeDisabled();
    await userEvent.click(await screen.findByText('20'));
    await expect(canvas.getByRole('textbox')).toHaveValue('2028-02-25');
    await userEvent.keyboard('{Escape}');
  },
};
export const Diagnostic: Story = {
  args: { format: 'yyyy-mm-dd hh:mm', value: '2028-02-28 15:45' },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Choose date' }));
    await userEvent.click(await screen.findByText('29'));
    await expect(canvas.getByRole('textbox')).toHaveValue('2028-02-29 15:45');
  },
};
