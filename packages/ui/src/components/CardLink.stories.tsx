import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardLink } from './CardLink';

const meta = {
  component: CardLink,
  args: { href: '#profile', children: 'View member profile' },
} satisfies Meta<typeof CardLink>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
