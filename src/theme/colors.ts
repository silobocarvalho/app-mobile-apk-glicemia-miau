import { GlucoseLevel } from '@/types/models';

export const COLORS = {
  background: '#F4F7F7',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF2F3',
  border: '#DCE4E5',
  borderStrong: '#C5D1D3',

  primary: '#0D9488',
  primaryDark: '#0F766E',
  primarySoft: '#CCFBF1',
  primaryBorder: '#99F6E4',

  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textInverse: '#FFFFFF',

  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  high: '#EA580C',
  highSoft: '#FFEDD5',
} as const;

export const GLUCOSE_LEVEL_META: Record<
  GlucoseLevel,
  { bg: string; text: string; border: string; label: string }
> = {
  low: {
    bg: '#FEE2E2',
    text: '#B91C1C',
    border: '#FCA5A5',
    label: 'Hipoglicemia',
  },
  target: {
    bg: '#DCFCE7',
    text: '#15803D',
    border: '#86EFAC',
    label: 'Controlada',
  },
  elevated: {
    bg: '#FEF3C7',
    text: '#B45309',
    border: '#FCD34D',
    label: 'Atenção',
  },
  high: {
    bg: '#FFEDD5',
    text: '#C2410C',
    border: '#FDBA74',
    label: 'Alta',
  },
};
