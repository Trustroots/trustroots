import { createFileRoute } from '@tanstack/react-router';
import lazyMap from '@/modules/core/client/components/lazyMap';

export const Route = createFileRoute('/food')({
  staticData: { title: 'Food Circle' },
  component: lazyMap(
    () => import('@/modules/tribes/client/components/FoodsharingMap'),
  ),
});
