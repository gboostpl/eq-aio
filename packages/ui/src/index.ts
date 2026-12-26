// System projektowy EQ-AIO: ciepłe, neutralne tło, białe powierzchnie, cienkie linie,
// butelkowa zieleń i mosiężny akcent. Nagłówki szeryfowe (Fraunces), treść Inter.
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { xs: 4, sm: 6, md: 8, lg: 10, pill: 999 } as const;
export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  display: 'Fraunces_600SemiBold',
} as const;
export const typography = {
  display: { fontSize: 34, lineHeight: 40, fontFamily: fonts.display, letterSpacing: -0.4 },
  title: { fontSize: 24, lineHeight: 30, fontFamily: fonts.display, letterSpacing: -0.2 },
  heading: { fontSize: 15, lineHeight: 21, fontFamily: fonts.semibold, letterSpacing: -0.1 },
  body: { fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  strong: { fontSize: 14, lineHeight: 20, fontFamily: fonts.medium },
  label: { fontSize: 13, lineHeight: 18, fontFamily: fonts.medium },
  caption: { fontSize: 12, lineHeight: 16, fontFamily: fonts.regular },
  overline: { fontSize: 11, lineHeight: 14, fontFamily: fonts.semibold, letterSpacing: 0.8, textTransform: 'uppercase' },
  metric: { fontSize: 28, lineHeight: 34, fontFamily: fonts.display, letterSpacing: -0.5 },
} as const;
export const breakpoints = { desktop: 900, columns: 1180 } as const;
/** Obszar dotyku na telefonie; na komputerze kontrolki są niższe. */
export const touchTarget = 44;

const light = {
  background: '#FAF8F4',
  surface: '#FFFFFF',
  subtle: '#F4F1EA',
  border: '#E9E4DA',
  borderStrong: '#D8D1C3',
  text: '#1C211D',
  muted: '#6B7068',
  faint: '#9A9D95',
  primary: '#1E4D38',
  primaryHover: '#173E2D',
  onPrimary: '#FFFFFF',
  tint: '#EAF1EC',
  hero: '#163B2B',
  onHero: '#F3EFE4',
  accent: '#A0722C',
  accentSurface: '#F8F0E0',
  danger: '#B3352A',
  dangerSurface: '#FBEDEA',
  success: '#2A7347',
  successSurface: '#E9F4EC',
  info: '#2F5D8A',
  infoSurface: '#EAF1F8',
  overlay: 'rgba(24, 28, 25, 0.34)',
};
export type Palette = typeof light;
const dark: Palette = {
  background: '#111412',
  surface: '#181C19',
  subtle: '#1F2421',
  border: '#2B312D',
  borderStrong: '#3A423C',
  text: '#ECEEE8',
  muted: '#A3AA9F',
  faint: '#737A71',
  primary: '#8BC6A3',
  primaryHover: '#A2D4B6',
  onPrimary: '#0E231A',
  tint: '#1F2F26',
  hero: '#1B3529',
  onHero: '#ECEEE8',
  accent: '#D9AC66',
  accentSurface: '#2E2618',
  danger: '#F09A8F',
  dangerSurface: '#38211E',
  success: '#90D0A4',
  successSurface: '#1C3124',
  info: '#93BDE6',
  infoSurface: '#1C2A38',
  overlay: 'rgba(0, 0, 0, 0.55)',
};
export const palettes = { light, dark };
