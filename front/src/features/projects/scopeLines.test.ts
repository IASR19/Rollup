import { describe, expect, it } from 'vitest';

import { scopeLines } from './scopeLines';

describe('scope detail', () => {
  it('splits the topics brought from the PMO sheet', () => {
    expect(scopeLines('Tipo de PMTS: FOOT PRINT; Tecnologias finais: 4G 700 · 5G 3500; Itens a retirar: BBU')).toEqual([
      { label: 'Tipo de PMTS', value: 'FOOT PRINT' },
      { label: 'Tecnologias finais', value: '4G 700 · 5G 3500' },
      { label: 'Itens a retirar', value: 'BBU' },
    ]);
  });

  it('keeps a "; " of a note inside its value', () => {
    expect(scopeLines('Tipo de PMTS: SITE NOVO; Observação do site: Acesso: portão 2; chave na portaria')).toEqual([
      { label: 'Tipo de PMTS', value: 'SITE NOVO' },
      { label: 'Observação do site', value: 'Acesso: portão 2; chave na portaria' },
    ]);
  });

  it('keeps text typed by hand as it is', () => {
    expect(scopeLines('Trocar antena; ver acesso')).toEqual([{ value: 'Trocar antena; ver acesso' }]);
    expect(scopeLines('Obs: só à noite; Acesso: portão')).toEqual([{ value: 'Obs: só à noite; Acesso: portão' }]);
    expect(scopeLines('  ')).toEqual([]);
    expect(scopeLines(null)).toEqual([]);
  });
});
