import { useControl } from '@vis.gl/react-maplibre';
import { AttributionControl, type Map as MapLibre } from 'maplibre-gl';
import { useTranslation } from 'react-i18next';

import createAttributionDisclosure from './createAttributionDisclosure';

export default function MapLibreAttributionControl() {
  const { t } = useTranslation('core');
  useControl(
    () => {
      const credits = new AttributionControl({
        compact: false,
        customAttribution:
          '<a href="https://maplibre.org/" target="_blank">MapLibre</a>',
      });
      let disclosure: HTMLDetailsElement;

      return {
        onAdd(map: MapLibre) {
          const attribution = credits.onAdd(map);
          attribution.classList.remove('maplibregl-ctrl');
          disclosure = createAttributionDisclosure(
            attribution,
            t('Map attribution'),
          );
          disclosure.classList.add('maplibregl-ctrl');
          return disclosure;
        },
        onRemove() {
          credits.onRemove();
          disclosure.remove();
        },
      };
    },
    { position: 'bottom-right' },
  );
  return null;
}
