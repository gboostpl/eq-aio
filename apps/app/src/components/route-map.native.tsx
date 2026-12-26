import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import { t } from '@eq/i18n';
import { View } from 'react-native';
import { bounds, hasBasemap, lineData, mapStyle, pointData, type LatLng } from './route-style';
import { Text } from './ui';

export function RouteMap({ segments, height = 260 }: { segments: LatLng[][]; height?: number }) {
  const box = bounds(segments);
  const last = segments.at(-1)?.at(-1);
  return (
    <>
      <View style={{ height, borderRadius: 12, overflow: 'hidden' }}>
        <Map style={{ flex: 1 }} mapStyle={mapStyle}>
          {box ? <Camera bounds={box} padding={{ top: 24, bottom: 24, left: 24, right: 24 }} /> : null}
          <GeoJSONSource id="route" data={lineData(segments)}>
            <Layer id="route" type="line" paint={{ 'line-color': '#2F5D46', 'line-width': 4 }} />
          </GeoJSONSource>
          {last ? (
            <GeoJSONSource id="here" data={pointData(last)}>
              <Layer id="here" type="circle" paint={{ 'circle-radius': 7, 'circle-color': '#b4541a', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' }} />
            </GeoJSONSource>
          ) : null}
        </Map>
      </View>
      {hasBasemap ? null : <Text variant="caption" muted>{t('ride.noBasemap')}</Text>}
    </>
  );
}
