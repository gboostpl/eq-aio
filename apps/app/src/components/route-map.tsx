import 'maplibre-gl/dist/maplibre-gl.css';
import { t } from '@eq/i18n';
import maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { bounds, hasBasemap, lineData, mapStyle, pointData, type LatLng } from './route-style';
import { Text } from './ui';

export function RouteMap({ segments, height = 260 }: { segments: LatLng[][]; height?: number }) {
  const node = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const box = bounds(segments);
  const last = segments.at(-1)?.at(-1);

  useEffect(() => {
    try {
      map.current = new maplibregl.Map({ container: node.current!, style: mapStyle, center: [19.4, 52.1], zoom: 5 });
      map.current.on('load', () => setReady(true));
    } catch {
      setFailed(true); // brak WebGL
    }
    return () => map.current?.remove();
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const set = (id: string, data: unknown, layer: maplibregl.LayerSpecification) => {
      const source = m.getSource(id) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(data as never);
      else {
        m.addSource(id, { type: 'geojson', data: data as never });
        m.addLayer(layer);
      }
    };
    set('route', lineData(segments), { id: 'route', type: 'line', source: 'route', paint: { 'line-color': '#2F5D46', 'line-width': 4 } });
    if (last) set('here', pointData(last), { id: 'here', type: 'circle', source: 'here', paint: { 'circle-radius': 7, 'circle-color': '#b4541a', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });
    if (box) m.fitBounds(box, { padding: 24, maxZoom: 16, duration: 0 });
  }, [ready, segments]);

  if (failed) return <Text muted>{t('ride.noMap')}</Text>;
  return (
    <>
      <div ref={node} style={{ height, borderRadius: 12, overflow: 'hidden' }} />
      {hasBasemap ? null : <Text variant="caption" muted>{t('ride.noBasemap')}</Text>}
    </>
  );
}
