import { SCOPE_GROUPS } from '@/features/pmo/types';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "Label: " of every scope field brought from the PMO sheet, at the start or after "; ". */
const TOPIC = new RegExp(
  `(?:^|;\\s+)(${SCOPE_GROUPS.flatMap((g) => g.fields.map(([, label]) => label))
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')}):\\s+`,
  'g',
);

/**
 * The site's scope detail as lines. Text brought from the PMO sheet is "Label: value; Label: value"
 * with the sheet's own labels, so it is split only there (a "; " inside a note stays in its value);
 * anything typed by hand stays as it is.
 */
export function scopeLines(text: string | null | undefined): { label?: string; value: string }[] {
  const t = (text ?? '').trim();
  if (!t) return [];
  const marks = [...t.matchAll(TOPIC)];
  if (marks.length < 2 || marks[0].index !== 0) return [{ value: t }];
  return marks.map((m, i) => ({
    label: m[1],
    value: t.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined).trim(),
  }));
}
