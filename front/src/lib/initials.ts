/**
 * Initials of a person for the avatar: the first letters of the first and last names ("Thales
 * Augusto Aires Ribeiro" → "TR"); one name gives one letter. Particles ("da", "de", "dos"…) and
 * anything that is not a letter are skipped.
 */
const PARTICLES = new Set(['da', 'de', 'di', 'do', 'du', 'das', 'dos', 'e']);

export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}]/gu, ''))
    .filter((w) => w && !PARTICLES.has(w.toLowerCase()));
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toLocaleUpperCase('pt-BR');
}

/** Avatar backgrounds: dark enough for white initials, in light and dark themes. */
export const AVATAR_COLORS = ['#295BFF', '#2F855A', '#C2621F', '#7C3AED', '#0E7490', '#B42C22', '#4D6B0E', '#9A6700', '#BE185D', '#475569'];

/** Always the same color for the same name (so a person is recognized across the board). */
export function avatarColor(name: string): string {
  let hash = 0;
  for (const ch of name.trim().toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}
