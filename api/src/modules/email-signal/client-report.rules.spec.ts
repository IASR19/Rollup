import {
  activityLabel,
  kindLabel,
  metaPlanLabel,
  REPORT_COLUMNS,
  reportBody,
  ReportRow,
  reportSubject,
  summaryLine,
  technologiesFrom,
} from './client-report.rules';

const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  siteCode: 'PEAPG',
  clientCode: 'PE588700',
  city: 'Água Preta',
  uf: 'PE',
  target: '2027-01',
  documentCode: 'PRE-SOLUCAO',
  kind: 'SN',
  technologies: '4G 700/1800 · 5G 3500',
  sentDate: '2026-12-13',
  ...over,
});

describe('client daily report', () => {
  it('has its own short table', () => {
    expect(REPORT_COLUMNS.map((c) => c.title)).toEqual([
      'Atividade',
      'Sigla',
      'Código do cliente',
      'Cidade/UF',
      'Tipo de site',
      'Tecnologias',
      'Meta plan',
      'Data real',
    ]);
  });

  it('names the activity and the type of site as the client does', () => {
    expect(activityLabel('PRE-SOLUCAO')).toBe('WR');
    expect(activityLabel('PPI')).toBe('PPI');
    expect(activityLabel('BOQ')).toBe('BOQ');
    expect(kindLabel('SN')).toBe('Site novo');
    expect(kindLabel('as')).toBe('Ampliação de site');
    expect(kindLabel('XX')).toBe('XX');
    expect(kindLabel(null)).toBeNull();
  });

  it('formats the target month as the client writes it', () => {
    expect(metaPlanLabel('2027-01')).toBe('jan/27');
    expect(metaPlanLabel('2027-12')).toBe('dez/27');
    expect(metaPlanLabel(null)).toBeNull();
  });

  it('reads the technologies of the work from the PMO sheet scope', () => {
    expect(technologiesFrom({ technology: '4G|5G', frequencies: '700/1800 | 3500' })).toBe(
      '4G 700/1800 · 5G 3500',
    );
    expect(technologiesFrom({ technology: '4G', frequencies: 'Ampliação BANDA 1.8GHz' })).toBe(
      '4G 1800',
    );
    // Not paired: the sheet's own text.
    expect(technologiesFrom({ technology: '4G|5G', frequencies: 'Bloqueio RF' })).toBe(
      '4G · 5G — Bloqueio RF',
    );
    expect(technologiesFrom({ technology: '5G' })).toBe('5G');
    expect(technologiesFrom(null)).toBeNull();
    expect(technologiesFrom({})).toBeNull();
  });

  it('counts war rooms and site types; mixed activities are counted by activity', () => {
    expect(summaryLine([row(), row({ siteCode: 'B' }), row({ siteCode: 'C', kind: 'AS' })])).toBe(
      'Total: 3 war rooms · 2 sites novos · 1 ampliação de site',
    );
    expect(
      summaryLine([
        row(),
        row({ documentCode: 'PPI', kind: 'AS' }),
        row({ documentCode: 'PPI', kind: 'AS' }),
      ]),
    ).toBe('Total: 3 atividades (1 WR, 2 PPI) · 1 site novo · 2 ampliações de site');
  });

  it('mixed activities: the text speaks of "atividades"', () => {
    const v = {
      projeto: 'VIVO Sirius',
      date: '2026-12-13',
      rows: [row(), row({ documentCode: 'PPI' })],
    };
    expect(reportSubject(v)).toBe(
      '[VIVO Sirius] Reporte diário — Atividades enviadas para análise — 13/12/2026',
    );
    expect(reportBody(v).text).toContain(
      'Informamos que, em 13/12/2026, foram enviadas para análise as seguintes atividades:',
    );
  });

  it('writes the subject and the body for the client', () => {
    const one = { projeto: 'VIVO Sirius', date: '2026-12-13', rows: [row()] };
    expect(reportSubject(one)).toBe(
      '[VIVO Sirius] Reporte diário — War room enviado para análise — 13/12/2026',
    );
    const many = { ...one, rows: [row(), row({ siteCode: 'PEIDT', kind: 'AS', city: null })] };
    expect(reportSubject(many)).toBe(
      '[VIVO Sirius] Reporte diário — War rooms enviados para análise — 13/12/2026',
    );

    const body = reportBody(many);
    expect(body.text).toContain('Prezados,');
    expect(body.text).toContain(
      'Informamos que, em 13/12/2026, foram enviados para análise os seguintes war rooms:',
    );
    expect(body.text).toContain('Total: 2 war rooms · 1 site novo · 1 ampliação de site');
    expect(body.text).toContain('Atenciosamente,');
    expect(body.text).toContain(
      'Atividade | Sigla | Código do cliente | Cidade/UF | Tipo de site | Tecnologias | Meta plan | Data real',
    );
    expect(body.text).toContain(
      'WR | PEAPG | PE588700 | Água Preta/PE | Site novo | 4G 700/1800 · 5G 3500 | jan/27 | 13/12/2026',
    );
    expect(body.text).toContain('WR | PEIDT | PE588700 | PE | Ampliação de site |');
    expect(body.html).toContain('<th style=');
    expect(body.html).toContain('Água Preta/PE');
  });

  it('escapes what comes from the sheet', () => {
    const body = reportBody({
      projeto: 'P<x>',
      date: '2026-12-13',
      rows: [row({ technologies: '<b>x</b>' })],
    });
    expect(body.html).not.toContain('<b>x</b>');
    expect(body.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(body.html).toContain('P&lt;x&gt;');
  });
});
