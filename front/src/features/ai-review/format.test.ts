import { describe, expect, it } from 'vitest';

import { aiReviewBlockMessage, aiReviewBlocksDelivery, aiReviewHeadline, findingNumber, groupFindings, matchesSeverity, parseSheetList, severityCounts } from './format';
import type { AiFindingView, AiReviewView } from './types';

const finding = (severity: AiFindingView['severity'], section: string): AiFindingView => ({
  severity,
  section,
  location: 'aba X',
  problem: 'p',
  premise: null,
  suggestion: 's',
});
const view = (over: Partial<AiReviewView>): AiReviewView => ({ required: true, status: 'DONE', eligibleFileName: null, ...over });

describe('aiReviewHeadline', () => {
  it('counts findings by severity', () => {
    const findings = [...Array.from({ length: 3 }, () => finding('IMPORTANT', 'A')), ...Array.from({ length: 4 }, () => finding('RECOMMENDED', 'A'))];
    expect(aiReviewHeadline(view({ findings }))).toBe('7 sugestões · 3 importantes · 4 recomendadas');
  });
  it('says so when nothing was found and the task was delivered', () => {
    expect(aiReviewHeadline(view({ findings: [], autoDelivered: true }))).toBe('Nenhuma sugestão — documento entregue automaticamente');
    expect(aiReviewHeadline(view({ findings: [] }))).toBe('Nenhuma sugestão');
  });
  it('uses the singular', () => {
    expect(aiReviewHeadline(view({ findings: [finding('IMPORTANT', 'A')] }))).toBe('1 sugestão · 1 importante');
  });
});

describe('groupFindings', () => {
  it('puts the task scope first and keeps the order of the rest', () => {
    const groups = groupFindings([
      finding('IMPORTANT', '2. Solução BBU'),
      finding('RECOMMENDED', '1. Energia'),
      finding('IMPORTANT', 'Escopo da tarefa'),
      finding('RECOMMENDED', '2. Solução BBU'),
    ]);
    expect(groups.map((g) => g.section)).toEqual(['Escopo da tarefa', '2. Solução BBU', '1. Energia']);
    expect(groups[1].items).toHaveLength(2);
  });
});

describe('severity filter', () => {
  const findings = [finding('IMPORTANT', 'A'), finding('RECOMMENDED', 'A'), finding('IMPORTANT', 'B')];
  it('counts the total and each severity', () => {
    expect(severityCounts(findings)).toEqual({ total: 3, important: 2, recommended: 1 });
    expect(severityCounts([])).toEqual({ total: 0, important: 0, recommended: 0 });
  });
  it('"ALL" keeps everything, a severity keeps only its own', () => {
    expect(findings.filter((f) => matchesSeverity(f, 'ALL'))).toHaveLength(3);
    expect(findings.filter((f) => matchesSeverity(f, 'IMPORTANT'))).toHaveLength(2);
    expect(findings.filter((f) => matchesSeverity(f, 'RECOMMENDED'))).toHaveLength(1);
  });
  it('numbers findings with two digits', () => {
    expect([1, 9, 10, 123].map(findingNumber)).toEqual(['01', '09', '10', '123']);
  });
});

describe('delivery gate', () => {
  const statuses = [null, 'QUEUED', 'PROCESSING', 'DONE', 'FAILED', 'WAIVED'] as const;
  it.each(statuses)('blocks only when required and not DONE/WAIVED (status %s)', (status) => {
    const released = status === 'DONE' || status === 'WAIVED';
    expect(aiReviewBlocksDelivery({ required: true, status })).toBe(!released);
    expect(aiReviewBlocksDelivery({ required: false, status })).toBe(false);
  });
  it('explains a failure differently from a pending review', () => {
    expect(aiReviewBlockMessage('FAILED')).toBe('A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.');
    expect(aiReviewBlockMessage('FAILED', 'AI_ERROR')).toBe('A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.');
    for (const s of [null, 'QUEUED', 'PROCESSING'] as const) expect(aiReviewBlockMessage(s)).toBe('Antes de entregar, peça a pré-revisão da IA e aguarde o resultado.');
  });
  it('after a recall, a swapped analysed file blocks again even when DONE', () => {
    expect(aiReviewBlocksDelivery({ required: true, status: 'DONE', stale: true })).toBe(true);
    expect(aiReviewBlocksDelivery({ required: true, status: 'DONE', stale: false })).toBe(false);
    expect(aiReviewBlockMessage('DONE', null, true)).toContain('trocou o arquivo analisado');
  });
  it('an unreadable file: the executor uploads another file and asks again', () => {
    expect(aiReviewBlockMessage('FAILED', 'FILE_UNREADABLE')).toBe('A pré-revisão da IA não conseguiu ler o arquivo. Envie outro arquivo e peça a pré-revisão de novo.');
  });
});

describe('parseSheetList', () => {
  it('uma aba por linha, sem vazias nem repetidas (ignorando maiúsculas)', () => {
    expect(parseSheetList(' Capa \n\nGABINETE*\ncapa')).toEqual(['Capa', 'GABINETE*']);
  });
  it('aceita quebra de linha do Windows', () => {
    expect(parseSheetList('SetUp\r\nEnergia\r\n')).toEqual(['SetUp', 'Energia']);
  });
});
