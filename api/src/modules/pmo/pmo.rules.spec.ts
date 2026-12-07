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

  it('writes every filled scope field into the site, in the panel order', () => {
    expect(
      scopeDetail({
        pmtsType: 'FOOT PRINT',
        workType: 'Lógico',
        technology: '5G',
        frequencies: '3500',
        existingTechnologies: '4G 700',
        finalTechnologies: '4G:700|5G:3500',
        equipmentNotes: 'AAU 32T32R',
        itemsToRemove: 'BBU',
        transport: 'RD',
        engStatus: '3.2.WAR ROOM - A PRODUZIR',
      }),
    ).toBe(
      [
        'Tipo de PMTS: FOOT PRINT',
        'Tipo de obra: Lógico',
        'Tecnologias existentes: 4G 700',
        'Tecnologia a instalar: 5G',
        'Frequências a instalar: 3500',
        'Tecnologias finais: 4G 700 · 5G 3500',
        'Equipamento (observação da obra): AAU 32T32R',
        'Itens a retirar: BBU',
        'Solução de transmissão: RD',
        'Status da engenharia: 3.2.WAR ROOM - A PRODUZIR',
      ].join('; '),
    );
    expect(scopeDetail({})).toBeUndefined();
    expect(scopeDetail({ siteNotes: 'x'.repeat(2100) })!.length).toBe(2000);
  });
});
