import {
  confidentialText,
  existingTechnologies,
  formatBandwidth,
  nextStepOf,
  parseInstalled,
  parseTechBands,
  scopeDetail,
  searchTerms,
  solutionPast,
  stageNumber,
} from './pmo.rules';

describe('pmo rules', () => {
  it('splits a search of several PMTS, ignoring blanks and repeats', () => {
    expect(searchTerms('CEODM')).toEqual(['CEODM']);
    expect(searchTerms(' CEODM; ce666423 ;;CEODM; São Miguel ;')).toEqual([
      'CEODM',
      'ce666423',
      'São Miguel',
    ]);
    expect(searchTerms(' ; ')).toEqual([]);
    expect(searchTerms(undefined)).toEqual([]);
  });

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

  it('tells what is left for us, from the validations first', () => {
    expect(stageNumber('11.WR APROVAÇÃO')).toBe(11);
    expect(stageNumber('sem etapa')).toBeNull();
    const flags = { wrSent: false, wrApproved: false, ppiDone: false };
    expect(nextStepOf({ stage: '04.BUSCA', ...flags })).toBe('ACQUISITION');
    expect(nextStepOf({ stage: '09.VISTORIA', ...flags })).toBe('SURVEY');
    expect(nextStepOf({ stage: '10.WR PENDENTE', ...flags })).toBe('SOLUTION');
    expect(nextStepOf({ stage: '11.WR APROVAÇÃO', ...flags, wrSent: true })).toBe(
      'SOLUTION_CLIENT',
    );
    expect(
      nextStepOf({ stage: '16.PO+OBRA', wrSent: true, wrApproved: true, ppiDone: false }),
    ).toBe('PPI');
    // Licensing after the solution: the validations win over the stage number.
    expect(
      nextStepOf({ stage: '08.LICENCIAMENTO', wrSent: true, wrApproved: true, ppiDone: true }),
    ).toBe('DONE');
    // Without the validations only the stage is known.
    expect(nextStepOf({ stage: '11.WR APROVAÇÃO' })).toBe('SOLUTION_CLIENT');
    expect(nextStepOf({ stage: '16.PO+OBRA' })).toBeNull();
    expect(nextStepOf({})).toBeNull();
  });

  it('tells when the WR (Pré-Solução) is already made', () => {
    expect(solutionPast('SOLUTION', '10.WR PENDENTE')).toBe(false);
    expect(solutionPast('SOLUTION_CLIENT', '11.WR APROVAÇÃO')).toBe(true);
    expect(solutionPast('DONE', '08.LICENCIAMENTO')).toBe(true);
    expect(solutionPast(null, '16.PO+OBRA')).toBe(true);
    expect(solutionPast(null, null)).toBe(false);
  });

  it('formats the bandwidth per frequency, leaving anything else as it is', () => {
    expect(formatBandwidth('4G_700;10;4G_2600X;20')).toBe('4G 700 (10 MHz) · 4G 2600X (20 MHz)');
    expect(formatBandwidth('BBU;RRU')).toBe('BBU;RRU');
    expect(formatBandwidth('20')).toBe('20');
  });

  it('hides the client and company topics from an executor of a confidential project', () => {
    const text =
      'Tipo de PMTS: SITE NOVO; Detentora do gabinete: AURORA; filial sul; Fabricante do gabinete: X; ' +
      'Observação do site: Falar com a Aurorá; Auroranet não é o cliente';
    expect(confidentialText(text, 'Aurora')).toBe(
      'Tipo de PMTS: SITE NOVO; Observação do site: Falar com a [cliente]; Auroranet não é o cliente',
    );
    expect(confidentialText(null, 'Aurora')).toBeNull();
  });
});
