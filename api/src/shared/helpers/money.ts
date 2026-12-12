/** Integer cents as Brazilian reais, e.g. 24000 → "R$ 240,00" (plain spaces, safe for e-mails and CSV). */
export function formatBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\s/g, ' ');
}
