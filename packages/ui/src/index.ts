// Tokeny EQ-AIO: ziemiste, spokojne barwy – las, siano, skóra.
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 20, pill: 999 } as const;
export const typography = {
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
} as const;
export const breakpoints = { desktop: 900 } as const;
export const touchTarget = 48;

const light = {
  background: '#F4F1E9',
  surface: '#FFFFFF',
  border: '#E7E1D3',
  tint: '#EAF0E9', // delikatne tło ikon i aktywnych pozycji
  hero: '#24493A',
  onHero: '#F6F3EA',
  text: '#1F2A22',
  muted: '#5C6459',
  primary: '#2F5D46',
  onPrimary: '#FFFFFF',
  accent: '#9A6A2F',
  danger: '#A4332A',
  dangerSurface: '#FBEAE7',
  success: '#2B6A3D',
  successSurface: '#E8F2E6',
};
export type Palette = typeof light;
const dark: Palette = {
  background: '#101511',
  surface: '#1A211C',
  border: '#2C352E',
  tint: '#233027',
  hero: '#1F3A2C',
  onHero: '#EDEFE8',
  text: '#EDEFE8',
  muted: '#A8B0A3',
  primary: '#8CC7A2',
  onPrimary: '#10231A',
  accent: '#D8A766',
  danger: '#F19A90',
  dangerSurface: '#3A1F1C',
  success: '#9BD3A5',
  successSurface: '#1D3323',
};
export const palettes = { light, dark };
