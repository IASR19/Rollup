import { existingTechnologies, parseInstalled, parseTechBands, scopeDetail } from './pmo.rules';

describe('pmo rules', () => {
  it('reads the final technologies, dropping empty ones', () => {
    const map = parseTechBands('3G:|4G:700/2600|5G:3500');
    expect([...map.entries()]).toEqual([
      ['4G', ['700', '2600']],
      ['5G', ['3500']],
    ]);
  });

  it('pairs technologies and frequencies of the installation, ignoring MIMO', () => {
    const map = parseInstalled('4G|5G', '700/1800/2100 + MIMO 1800/2100 | 3500');
    expect(map && [...map.entries()]).toEqual([
      ['4G', ['700', '1800', '2100']],
      ['5G', ['3500']],
    ]);
    expect(parseInstalled('4G|5G', '3500')).toBeNull();
    expect(parseInstalled('3G|4G', 'Reconfiguração RS c/ Amp Banda')).toBeNull();
  });

  it('reads the clear free-text installations', () => {
    expect([...parseInstalled('4G', 'Ampliação BANDA 1.8GHz')!.entries()]).toEqual([
      ['4G', ['1800']],
    ]);
    expect([...parseInstalled('4G', '700I')!.entries()]).toEqual([['4G', ['700']]]);
    expect(parseInstalled('3G|4G', 'Bloqueio RF')!.size).toBe(0);
    expect(parseInstalled('4G', 'MIMO 1800M/2100M/2600M')!.size).toBe(0);
  });

  it('tells the technologies already on the site', () => {
    expect(
      existingTechnologies({
        kind: 'AS',
        technology: '5G',
        frequencies: '3500',
        finalTechnologies: '3G:2100|4G:700/2600|5G:3500',
      }),
    ).toBe('3G 2100 · 4G 700/2600');
    expect(
      existingTechnologies({
        kind: 'AS',
        technology: '4G',
        frequencies: '700',
        finalTechnologies: '4G:700',
      }),
    ).toBe('Nenhuma');
    expect(existingTechnologies({ kind: 'SN', finalTechnologies: '4G:700' })).toBe(
      'Nenhuma (site novo)',
    );
    // Nothing new installed: the final technologies are already there (repeats removed).
    expect(
      existingTechnologies({
        kind: 'AS',
        technology: '3G|4G',
        frequencies: 'Bloqueio RF',
        finalTechnologies: '3G:850|4G:700/1800/1800',
      }),
    ).toBe('3G 850 · 4G 700/1800');
    expect(
      existingTechnologies({
        kind: 'AS',
        technology: '4G',
        frequencies: 'Ampliação BANDA 1.8GHz',
        finalTechnologies: '2G:1800/1900|4G:700/1800',
      }),
    ).toBe('2G 1800/1900 · 4G 700');
    expect(
      existingTechnologies({
        kind: 'AS',
        technology: '3G|4G',
        frequencies: 'Reconfiguração RS c/ Amp Banda',
        finalTechnologies: '4G:700',
      }),
    ).toBeUndefined();
  });

  it('writes the scope of the site, only with what the sheet has', () => {
    expect(
      scopeDetail({
        pmtsType: 'FOOT PRINT',
        workType: 'Lógico',
        technology: '5G',
        frequencies: '3500',
        existingTechnologies: '4G 700',
        finalTechnologies: '4G:700|5G:3500',
        transport: 'RD',
      }),
    ).toBe(
      [
        'Intervenção: FOOT PRINT · Lógico',
        'Tecnologias existentes: 4G 700',
        'Instalar: 5G · 3500',
        'Tecnologias finais: 4G 700 · 5G 3500',
        'Transmissão: RD',
      ].join('; '),
    );
    expect(scopeDetail({})).toBeUndefined();
  });
});
