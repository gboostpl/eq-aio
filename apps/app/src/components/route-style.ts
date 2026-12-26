// Styl i dane mapy wspólne dla web i native.
const URL = process.env.EXPO_PUBLIC_MAP_STYLE_URL;
export const hasBasemap = Boolean(URL);
export const mapStyle = URL || {
  version: 8 as const,
  sources: {},
  layers: [{ id: 'background', type: 'background' as const, paint: { 'background-color': '#eef0e9' } }],
};

export type LatLng = [lat: number, lng: number];

export const lineData = (segments: LatLng[][]) => ({
  type: 'FeatureCollection' as const,
  features: segments
    .filter((s) => s.length > 1)
    .map((s) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: s.map(([lat, lng]) => [lng, lat]) } })),
});
export const pointData = (p: LatLng) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: [p[1], p[0]] } });

/** [zachód, południe, wschód, północ] z marginesem, żeby pojedynczy punkt też miał skalę. */
export function bounds(segments: LatLng[][]): [number, number, number, number] | null {
  const all = segments.flat();
  if (!all.length) return null;
  const lats = all.map((p) => p[0]);
  const lngs = all.map((p) => p[1]);
  const pad = 0.0008;
  return [Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad];
}
