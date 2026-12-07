/**
 * Design tokens — Rollup identity (Guia de Identidade Rollup Telecom).
 *   #102A43 Azul Petróleo (primária) · #295BFF Azul Cobalto (secundária) · #B7E34B Verde-Lima (destaque)
 *   #64748B Cinza Ardósia (neutro) · #F5F7FA Off-White (fundo) · #FFFFFF (superfícies)
 *   Manrope: títulos, destaques e navegação · Inter: textos, conteúdo e dados.
 * Rules: the lime accent (main CTA) always carries dark ink for contrast; danger only for alerts and
 * destructive actions; status colors always come with a text label.
 */
export const tokens = {
  navy: '#102A43', // primary brand surface (sidebar, login panel)
  navyDeep: '#0B1F33',
  navyLine: '#1E3A57',
  primary: '#295BFF', // cobalt: links, focus ring, selection
  primaryDark: '#1E46D6',
  accent: '#B7E34B', // lime: main call-to-action background
  accentBorder: '#A3CF36',
  accentInk: '#102A43', // text on the accent
  danger: '#D93025',
  ink: '#102A43',
  muted: '#64748B',
  canvas: '#F5F7FA',
  line: '#E2E7EE',
  lineSoft: '#EDF1F5',
  soft: '#F9FAFC',
  white: '#FFFFFF',
  green: '#2F855A',
  navText: '#AFC0D3',
  navActiveBg: 'rgba(183,227,75,.12)',
  label: '#3E5068',
  inputBorder: '#D5DCE6',
  inputText: '#1B2F45',
  tableHead: '#64748B',
  tableText: '#2C3E55',
  subtle: '#8A97A8',
  radius: 8,
  radiusSm: 6,
  sidebarWidth: 232,
  headerHeight: 60,
  fontDisplay: "'Manrope Variable', Manrope, 'Segoe UI', Arial, sans-serif",
  fontText: "'Inter Variable', Inter, 'Segoe UI', Arial, sans-serif",
} as const;

export type Tone = 'neutral' | 'green' | 'yellow' | 'red' | 'blue' | 'lime';

export const chipTones: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: '#EEF1F5', fg: '#55657A' },
  green: { bg: '#E6F4EC', fg: '#276B47' },
  yellow: { bg: '#FFF3D1', fg: '#835F00' },
  red: { bg: '#FCEBEA', fg: '#B42C22' },
  blue: { bg: '#E8EEFF', fg: '#1E46D6' },
  lime: { bg: '#F1F9DC', fg: '#4D6B0E' },
};

export const noteTones: Record<Exclude<Tone, 'neutral' | 'lime'> | 'info', { bg: string; border: string; fg: string }> = {
  info: { bg: '#F2F5FF', border: '#DCE4FB', fg: '#33507E' },
  blue: { bg: '#F2F5FF', border: '#DCE4FB', fg: '#33507E' },
  yellow: { bg: '#FFF9E9', border: '#F2E6BE', fg: '#7A6220' },
  green: { bg: '#F0F8F3', border: '#D5EADB', fg: '#2F6646' },
  red: { bg: '#FFF2F1', border: '#F0D3D0', fg: '#9E3B33' },
};
