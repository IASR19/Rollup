import { buildScopeSheet } from './scope-sheet';

const SITE = {
  siteCode: 'UTU',
  clientCode: 'PMTS-12345',
  name: 'Uberlândia Centro',
  uf: 'MG',
  city: 'Uberlândia',
  address: null,
  latitude: -18.912345,
  longitude: -48.27654,
  towerOwner: 'American Tower',
  scopeName: 'Expansão',
  scopeDetail: null,
};

describe('buildScopeSheet', () => {
  it('without scope detail: partial, with the site identification', () => {
    const sheet = buildScopeSheet(SITE);
    expect(sheet.partial).toBe(true);
    expect(sheet.text).toContain('Sigla: UTU');
    expect(sheet.text).toContain('UF: MG');
    expect(sheet.text).toContain('Código do cliente (PMTS): PMTS-12345');
    expect(sheet.text).toContain('Município: Uberlândia');
    expect(sheet.text).toContain('Coordenadas: -18.912345, -48.27654');
    expect(sheet.text).toContain('Detentora: American Tower');
    expect(sheet.text).toContain('Tipo de escopo: Expansão');
    expect(sheet.text).toContain('Endereço: não informado');
    // The model is told the comparison with the task scope is partial.
    expect(sheet.text).toContain(
      'Detalhe do escopo: não detalhado no Rollup. Conferência de escopo parcial: compare a ' +
        'identificação e o tipo de escopo;',
    );
    expect(sheet.text).not.toMatch(/só a camada 2/);
  });

  it('blank scope detail is the same as none', () => {
    expect(buildScopeSheet({ ...SITE, scopeDetail: '  \n ' }).partial).toBe(true);
  });

  it('with scope detail: not partial, one "Rótulo: valor" per line', () => {
    const sheet = buildScopeSheet({
      ...SITE,
      scopeDetail: [
        'Tipo de obra: Lógico',
        'Tecnologias existentes: 4G 700',
        'Tecnologia a instalar: 5G',
        'Frequências a instalar: 3500',
        'Tecnologias finais: 4G 700 · 5G 3500',
        'Itens a retirar: RRU 850; RRU 700',
      ].join('; '),
    });
    expect(sheet.partial).toBe(false);
    const lines = sheet.text.split('\n');
    expect(lines).toContain('Tipo de obra: Lógico');
    expect(lines).toContain('Tecnologias existentes: 4G 700');
    expect(lines).toContain('Tecnologia a instalar: 5G');
    expect(lines).toContain('Frequências a instalar: 3500');
    expect(lines).toContain('Tecnologias finais: 4G 700 · 5G 3500');
    // A "; " not followed by a new label stays inside the value.
    expect(lines).toContain('Itens a retirar: RRU 850; RRU 700');
    expect(sheet.text).not.toMatch(/não detalhado no Rollup/);
  });

  it('accepts a detail already written one item per line', () => {
    const sheet = buildScopeSheet({
      ...SITE,
      scopeDetail: 'Intervenção: Expansão 5G\r\nMIMO: 64T64R\n\nObjetivo: Cobertura',
    });
    const lines = sheet.text.split('\n');
    expect(lines).toEqual(
      expect.arrayContaining(['Intervenção: Expansão 5G', 'MIMO: 64T64R', 'Objetivo: Cobertura']),
    );
  });

  it('missing identification fields say so instead of leaving a blank', () => {
    const sheet = buildScopeSheet({
      ...SITE,
      name: null,
      city: null,
      latitude: null,
      longitude: null,
      towerOwner: null,
      scopeName: null,
    });
    expect(sheet.text).toContain('Nome do site: não informado');
    expect(sheet.text).toContain('Coordenadas: não informadas');
    expect(sheet.text).toContain('Tipo de escopo: não informado');
  });
});
