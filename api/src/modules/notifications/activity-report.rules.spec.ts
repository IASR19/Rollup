import { buildActivityReport, REPORT_MAX_DELIVERIES, ReportEvent } from './activity-report.rules';

const NONE = { waiting: 0, overdue: 0, issues: 0 };
const ev = (over: Partial<ReportEvent> = {}): ReportEvent => ({
  action: 'DELIVER',
  day: '2026-12-22',
  partner: 'Thales',
  site_code: 'SP001',
  deliverable: 'Pré-Solução',
  project: 'Sirius',
  ...over,
});

describe('activity report', () => {
  it('says nothing when nothing happened and nothing is waiting', () => {
    expect(buildActivityReport('DAILY', '2026-12-22', '2026-12-22', [], NONE)).toBeNull();
  });

  it('daily: what was done, by whom, each delivery and what is waiting', () => {
    const r = buildActivityReport(
      'DAILY',
      '2026-12-22',
      '2026-12-22',
      [
        ev(),
        ev({ site_code: 'SP002' }),
        ev({ deliverable: 'PPI' }),
        ev({ partner: 'Ana', site_code: 'RJ001' }),
        ev({ action: 'APPROVE' }),
      ],
      { waiting: 3, overdue: 0, issues: 1 },
    )!;
    expect(r.title).toBe('Relatório diário de 22/12');
    expect(r.body).toBe(
      [
        'Feito em 22/12 (terça)',
        '• 4 atividade(s) entregue(s) para revisão',
        '• 1 atividade(s) aprovada(s) pela Rollup',
        '',
        'Entregas por executor',
        '• Thales: 3 (2 Pré-Solução, 1 PPI)',
        '• Ana: 1 (1 Pré-Solução)',
        '',
        'O que foi entregue',
        '• SP001 · Pré-Solução (Sirius): Thales',
        '• SP002 · Pré-Solução (Sirius): Thales',
        '• SP001 · PPI (Sirius): Thales',
        '• RJ001 · Pré-Solução (Sirius): Ana',
        '',
        'Situação agora',
        '• 3 entrega(s) aguardando revisão',
        '• 1 pendência(s) em aberto',
      ].join('\n'),
    );
  });

  it('daily: a quiet day with work waiting still says so', () => {
    const r = buildActivityReport('DAILY', '2026-12-22', '2026-12-22', [], {
      ...NONE,
      overdue: 2,
    })!;
    expect(r.body).toContain('• Nenhuma atividade movimentada');
    expect(r.body).toContain('• 2 atividade(s) atrasada(s)');
    expect(r.body).not.toContain('Entregas por executor');
  });

  it('daily: a long list is cut and the rest summed up', () => {
    const many = Array.from({ length: REPORT_MAX_DELIVERIES + 4 }, () => ev());
    const r = buildActivityReport('DAILY', '2026-12-22', '2026-12-22', many, NONE)!;
    expect(r.body.match(/• SP001/g)).toHaveLength(REPORT_MAX_DELIVERIES);
    expect(r.body).toContain('• e mais 4');
  });

  it('weekly: deliveries per day instead of one by one', () => {
    const r = buildActivityReport(
      'WEEKLY',
      '2026-12-21',
      '2026-12-27',
      [ev(), ev({ day: '2026-12-24', partner: null })],
      NONE,
    )!;
    expect(r.title).toBe('Relatório semanal de 21/12 a 27/12');
    expect(r.body).toContain('Entregas por dia\n• terça, 22/12: 1\n• quinta, 24/12: 1');
    expect(r.body).toContain('• Sem executor: 1 (1 Pré-Solução)');
    expect(r.body).not.toContain('O que foi entregue');
  });
});
