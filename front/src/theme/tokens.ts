/**
 * Design tokens — Rollup identity (Guia de Identidade Rollup Telecom).
 *   #102A43 Azul Petróleo (primária) · #295BFF Azul Cobalto (secundária) · #B7E34B Verde-Lima (destaque)
 *   #64748B Cinza Ardósia (neutro) · #F5F7FA Off-White (fundo) · #FFFFFF (superfícies)
 *   Manrope: títulos, destaques e navegação · Inter: textos, conteúdo e dados.
 * Rules: the lime accent (main CTA) always carries dark ink for contrast; danger only for alerts and
 * destructive actions; status colors always come with a text label.
 *
 * Light and dark: every color is a CSS variable (`var(--rl-…)`) whose value depends on
 * `<html data-theme>`, so components keep using `tokens.x` and switch with the theme. The navy
 * brand surfaces (sidebar, login panel) and the lime accent are the same in both themes. The dark
 * theme is built from the brand navy (no pure black), with lighter surfaces for elevation.
 */

const light = {
  navy: '#102A43', // primary brand surface (sidebar, login panel)
  navyDeep: '#0B1F33',
  navyLine: '#1E3A57',
  navText: '#AFC0D3',
  navActiveBg: 'rgba(183,227,75,.12)',
  primary: '#295BFF', // cobalt: links, focus ring, selection
  /** Second chart series (validated with the primary for color-blind separation). */
  seriesAlt: '#C2621F',
  /** Neutral chart series: "not checked yet" next to the two series (labels always beside it). */
  seriesNeutral: '#A3ADBA',
  /**
   * One-hue ramp for ordered steps (what is left on a PMTS, from waiting for acquisition to done):
   * monotone lightness, the pale end still 2:1 on the surface (validated, light and dark).
   */
  step1: '#99B3EE',
  step2: '#7899E6',
  step3: '#567DE2',
  step4: '#325CE3',
  step5: '#2143B9',
  step6: '#152F87',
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
  /** Surface of panels, cards and inputs (white in the light theme). */
  white: '#FFFFFF',
  green: '#2F855A',
  label: '#3E5068',
  inputBorder: '#D5DCE6',
  inputBorderHover: '#BFC8D6',
  inputText: '#1B2F45',
  tableHead: '#64748B',
  tableText: '#2C3E55',
  subtle: '#8A97A8',
  disabledBg: '#F7F8FA',
  /** Drop zones and hovered droppable areas. */
  highlight: '#EEF3FF',
  surfaceMuted: '#F2F3F6',
  stageSoft: '#C9D6F5',
  shadow: 'rgba(16,42,67,.18)',
  dialogShadow: 'rgba(20,33,54,.12)',
};

type ColorKey = keyof typeof light;

const dark: Record<ColorKey, string> = {
  ...light,
  primary: '#6B8CFF',
  seriesAlt: '#E0823C',
  seriesNeutral: '#64768A',
  // Dark theme: the ramp flips, the first step sits closest to the surface.
  step1: '#355197',
  step2: '#4265C2',
  step3: '#537BE8',
  step4: '#6F97F8',
  step5: '#90B2FF',
  step6: '#B8D1FF',
  primaryDark: '#5576F0',
  danger: '#F0645A',
  ink: '#E6EDF5',
  muted: '#93A4B8',
  canvas: '#0B1724',
  line: '#233648',
  lineSoft: '#1B2D3E',
  soft: '#152636',
  white: '#11202F',
  green: '#4FB582',
  label: '#B9C6D4',
  inputBorder: '#2C4258',
  inputBorderHover: '#3B5672',
  inputText: '#E6EDF5',
  tableHead: '#93A4B8',
  tableText: '#CBD6E2',
  subtle: '#6F8196',
  disabledBg: '#172838',
  highlight: '#18294A',
  surfaceMuted: '#182A3B',
  stageSoft: '#2A3F66',
  shadow: 'rgba(0,0,0,.5)',
  dialogShadow: 'rgba(0,0,0,.45)',
};

export type Tone = 'neutral' | 'green' | 'yellow' | 'red' | 'blue' | 'lime';
type NoteTone = Exclude<Tone, 'neutral' | 'lime'> | 'info';

const chipLight: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: '#EEF1F5', fg: '#55657A' },
  green: { bg: '#E6F4EC', fg: '#276B47' },
  yellow: { bg: '#FFF3D1', fg: '#835F00' },
  red: { bg: '#FCEBEA', fg: '#B42C22' },
  blue: { bg: '#E8EEFF', fg: '#1E46D6' },
  lime: { bg: '#F1F9DC', fg: '#4D6B0E' },
};
const chipDark: typeof chipLight = {
  neutral: { bg: '#1F3043', fg: '#B4C1CF' },
  green: { bg: '#163527', fg: '#7BD3A4' },
  yellow: { bg: '#3A2F0B', fg: '#F0C95A' },
  red: { bg: '#3D1A18', fg: '#F49A92' },
  blue: { bg: '#1A2A55', fg: '#9DB4FF' },
  lime: { bg: '#26330E', fg: '#C6E97A' },
};
const noteLight: Record<NoteTone, { bg: string; border: string; fg: string }> = {
  info: { bg: '#F2F5FF', border: '#DCE4FB', fg: '#33507E' },
  blue: { bg: '#F2F5FF', border: '#DCE4FB', fg: '#33507E' },
  yellow: { bg: '#FFF9E9', border: '#F2E6BE', fg: '#7A6220' },
  green: { bg: '#F0F8F3', border: '#D5EADB', fg: '#2F6646' },
  red: { bg: '#FFF2F1', border: '#F0D3D0', fg: '#9E3B33' },
};
const noteDark: typeof noteLight = {
  info: { bg: '#14223F', border: '#243A66', fg: '#AFC3F2' },
  blue: { bg: '#14223F', border: '#243A66', fg: '#AFC3F2' },
  yellow: { bg: '#2C250E', border: '#4A3D14', fg: '#EBD08A' },
  green: { bg: '#12291F', border: '#1F4434', fg: '#9ED7B6' },
  red: { bg: '#2E1615', border: '#55302C', fg: '#F2ABA4' },
};

export type ThemeMode = 'light' | 'dark';

/** Raw values per theme (MUI's palette needs real colors to derive hover and disabled shades). */
export const palettes: Record<ThemeMode, Record<ColorKey, string>> = { light, dark };

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const ref = (name: string) => `var(--rl-${name})`;

const colorTokens = Object.fromEntries(Object.keys(light).map((k) => [k, ref(kebab(k))])) as Record<ColorKey, string>;

export const tokens = {
  ...colorTokens,
  radius: 8,
  radiusSm: 6,
  sidebarWidth: 232,
  headerHeight: 60,
  fontDisplay: "'Manrope Variable', Manrope, 'Segoe UI', Arial, sans-serif",
  fontText: "'Inter Variable', Inter, 'Segoe UI', Arial, sans-serif",
} as const;

const mapTones = <T extends Record<string, Record<string, string>>>(source: T, prefix: string) =>
  Object.fromEntries(Object.entries(source).map(([tone, parts]) => [tone, Object.fromEntries(Object.keys(parts).map((p) => [p, ref(`${prefix}-${tone}-${p}`)]))])) as T;

export const chipTones = mapTones(chipLight, 'chip');
export const noteTones = mapTones(noteLight, 'note');

/** CSS variable declarations of one theme (used by the global stylesheet). */
function declarations(mode: ThemeMode) {
  const out: string[] = [];
  for (const [k, v] of Object.entries(palettes[mode])) out.push(`--rl-${kebab(k)}: ${v};`);
  for (const [tone, parts] of Object.entries(mode === 'light' ? chipLight : chipDark)) for (const [p, v] of Object.entries(parts)) out.push(`--rl-chip-${tone}-${p}: ${v};`);
  for (const [tone, parts] of Object.entries(mode === 'light' ? noteLight : noteDark)) for (const [p, v] of Object.entries(parts)) out.push(`--rl-note-${tone}-${p}: ${v};`);
  return out.join(' ');
}

export const themeVariablesCss = `
:root, [data-theme="light"] { ${declarations('light')} color-scheme: light; }
[data-theme="dark"] { ${declarations('dark')} color-scheme: dark; }
`;
