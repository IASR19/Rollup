/** Money of the AI management screens: integer micro-dollars (US$ 1 = 1_000_000). */

const MICRO = 1_000_000;

function group(int: string) {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** `82_400_000` → "US$ 82,40"; under one cent "US$ 0,0035"; zero "US$ 0,00". */
export function formatUsd(micro: number): string {
  const sign = micro < 0 ? '-' : '';
  const abs = Math.abs(Math.round(micro));
  if (abs > 0 && abs < 10_000) return `${sign}US$ 0,${String(abs).padStart(6, '0').slice(0, 4)}`;
  const cents = Math.round(abs / 10_000);
  return `${sign}US$ ${group(String(Math.floor(cents / 100)))},${String(cents % 100).padStart(2, '0')}`;
}

/** "≈ R$ 451" (whole reais) or null when there is no exchange rate. */
export function formatBrl(micro: number, rate: number | null): string | null {
  if (rate === null || rate === undefined) return null;
  const reais = Math.round((micro / MICRO) * rate);
  return `≈ R$ ${group(String(reais))}`;
}

/** "1.234.567" split by `sep` → "1234567"; null unless the groups are 1-3 digits then 3 digits each. */
function ungroup(text: string, sep: string): string | null {
  const [head, ...rest] = text.split(sep);
  if (!rest.length) return head;
  const ok = /^[1-9]\d{0,2}$/.test(head) && rest.every((g) => /^\d{3}$/.test(g));
  return ok ? head + rest.join('') : null;
}

/**
 * Typed dollars → micro-dollars; null when invalid or not above zero. Takes the pt-BR form
 * ("1.250,00") and the US form of the Anthropic Console ("$1,250.00"): with both separators the
 * last one is the decimal one. With a single separator followed by exactly three digits, an amount
 * reads it as thousands ("1.250" or "1,250" → 1250; dollars have two decimals), unless the first
 * group is 0 ("0.075"); a price (`price`, per million tokens, may have three decimals) always reads
 * a single separator as the decimal one.
 */
export function parseUsd(text: string, { price = false }: { price?: boolean } = {}): number | null {
  const s = text.replace(/US\$|\$/gi, '').replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  let int: string | null = s;
  let frac = '';
  if (lastSep >= 0) {
    const sep = s[lastSep];
    const both = s.includes('.') && s.includes(',');
    const repeated = s.indexOf(sep) !== lastSep;
    const tail = s.slice(lastSep + 1);
    if (!both && (repeated || (!price && tail.length === 3 && s[0] !== '0'))) {
      int = ungroup(s, sep);
    } else {
      frac = tail;
      int = ungroup(s.slice(0, lastSep), sep === '.' ? ',' : '.');
    }
  }
  if (int === null || !/^\d+$/.test(int) || !/^\d{0,6}$/.test(frac)) return null;
  const micro = Number(int) * MICRO + Number(frac.padEnd(6, '0'));
  return Number.isSafeInteger(micro) && micro > 0 ? micro : null;
}

/** Micro-USD per million tokens → "4,00" (more decimals only when needed). */
export function pricePerMillion(micro: number): string {
  const whole = Math.floor(micro / MICRO);
  let frac = String(micro % MICRO).padStart(6, '0').replace(/0+$/, '');
  frac = frac.padEnd(2, '0');
  return `${group(String(whole))},${frac}`;
}

/** "3 executores com menos de 3 documentos ficaram de fora." or null when nobody was left out. */
export function excludedCaption(excluded: number, minDocs: number): string | null {
  if (excluded <= 0) return null;
  return excluded === 1
    ? `1 executor com menos de ${minDocs} documentos ficou de fora.`
    : `${excluded} executores com menos de ${minDocs} documentos ficaram de fora.`;
}

/** Average per document with one decimal: 0.2 → "0,2". */
export function perDoc(n: number): string {
  return n.toFixed(1).replace('.', ',');
}

/** 0..1 ratio → "58%". */
export function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/** Months from `first` to `last` (YYYY-MM), newest first. */
export function monthRange(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = last.split('-').map(Number);
  const [fy, fm] = first.split('-').map(Number);
  while (y > fy || (y === fy && m >= fm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (--m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}
