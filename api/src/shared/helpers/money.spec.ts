import { formatBrl } from './money';

describe('formatBrl', () => {
  it('writes cents as reais with a plain space after R$', () => {
    expect(formatBrl(24000)).toBe('R$ 240,00');
    expect(formatBrl(3000)).toBe('R$ 30,00');
    expect(formatBrl(123456789)).toBe('R$ 1.234.567,89');
    expect(formatBrl(0)).toBe('R$ 0,00');
  });
});
