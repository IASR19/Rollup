import {
  AiReviewError,
  FINDINGS_JSON_SCHEMA,
  MAX_FINDINGS,
  parseFindings,
  SCOPE_SECTION,
} from './findings-schema';

function finding(over: Record<string, unknown> = {}) {
  return {
    severity: 'RECOMMENDED',
    section: '2. Solução BBU',
    topic: 'Placa da banda base incorreta',
    location: 'aba DIAGRAMA DE RF E BBU, página 7',
    problem: 'Placa do N3500 está como UBBPg2.',
    premise: 'N3500 usa UBBPg3b.',
    suggestion: 'Trocar a placa no bayface futuro.',
    ...over,
  };
}

/** Every object in the schema must close its properties and require all of them (structured outputs). */
function checkObjects(node: unknown, path = '$'): void {
  if (!node || typeof node !== 'object') return;
  const n = node as Record<string, unknown>;
  if (n.type === 'object') {
    expect({ path, additionalProperties: n.additionalProperties }).toEqual({
      path,
      additionalProperties: false,
    });
    const props = Object.keys(n.properties as object).sort();
    expect({ path, required: [...(n.required as string[])].sort() }).toEqual({
      path,
      required: props,
    });
  }
  for (const [k, v] of Object.entries(n)) checkObjects(v, `${path}.${k}`);
}

describe('FINDINGS_JSON_SCHEMA', () => {
  it('closes and requires every object', () => {
    checkObjects(FINDINGS_JSON_SCHEMA);
  });

  it('requires a topic string on every finding', () => {
    const item = (FINDINGS_JSON_SCHEMA.properties.findings as any).items;
    expect(item.properties.topic.type).toBe('string');
    expect(item.required).toContain('topic');
  });

  it('lists the two severities', () => {
    const item = (FINDINGS_JSON_SCHEMA.properties.findings as any).items;
    expect(item.properties.severity.enum).toEqual(['IMPORTANT', 'RECOMMENDED']);
  });
});

describe('parseFindings', () => {
  it('accepts a valid review', () => {
    const parsed = parseFindings({ summary: 'Duas divergências.', findings: [finding()] });
    expect(parsed.summary).toBe('Duas divergências.');
    expect(parsed.findings).toEqual([finding()]);
  });

  it('accepts an empty list (no suggestions)', () => {
    const parsed = parseFindings({ summary: 'Nada a apontar.', findings: [] });
    expect(parsed.findings).toEqual([]);
  });

  it('rejects an unknown severity', () => {
    expect(() =>
      parseFindings({ summary: 'x', findings: [finding({ severity: 'CRITICAL' })] }),
    ).toThrow(AiReviewError);
  });

  it.each([
    ['not an object', 'texto solto'],
    ['null', null],
    ['no summary', { findings: [] }],
    ['findings not a list', { summary: 'x', findings: {} }],
    ['finding not an object', { summary: 'x', findings: ['a'] }],
    ['missing topic', { summary: 'x', findings: [finding({ topic: undefined })] }],
    ['topic of the wrong type', { summary: 'x', findings: [finding({ topic: 3 })] }],
    ['missing problem', { summary: 'x', findings: [finding({ problem: undefined })] }],
    ['premise of the wrong type', { summary: 'x', findings: [finding({ premise: 3 })] }],
    ['every finding blank', { summary: 'x', findings: [finding({ problem: '   ' })] }],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseFindings(raw)).toThrow(AiReviewError);
  });

  it('forces IMPORTANT and a null premise in the task scope section (§6.5)', () => {
    const parsed = parseFindings({
      summary: 'x',
      findings: [
        finding({ section: SCOPE_SECTION, severity: 'RECOMMENDED', premise: 'qualquer coisa' }),
      ],
    });
    expect(parsed.findings[0].severity).toBe('IMPORTANT');
    expect(parsed.findings[0].section).toBe('Escopo da tarefa');
    expect(parsed.findings[0].premise).toBeNull();
  });

  it.each(['section', 'location', 'problem', 'suggestion'])(
    'drops a finding with a blank %s and keeps the others',
    (field) => {
      const parsed = parseFindings({
        summary: 'x',
        findings: [
          finding({ [field]: '  ', problem: field === 'problem' ? ' ' : 'vazio' }),
          finding(),
        ],
      });
      expect(parsed.findings).toEqual([finding()]);
    },
  );

  it('counts the 60 after dropping blank findings', () => {
    const many = [
      finding({ suggestion: '' }),
      ...Array.from({ length: 70 }, (_, i) => finding({ problem: `p${i}` })),
    ];
    const parsed = parseFindings({ summary: 'x', findings: many });
    expect(parsed.findings).toHaveLength(60);
    expect(parsed.findings[0].problem).toBe('p0');
  });

  it('recognises the scope section regardless of case and spaces', () => {
    const parsed = parseFindings({
      summary: 'x',
      findings: [finding({ section: '  escopo da TAREFA ', severity: 'RECOMMENDED' })],
    });
    expect(parsed.findings[0]).toMatchObject({
      severity: 'IMPORTANT',
      section: 'Escopo da tarefa',
    });
  });

  it('a blank topic falls back to the section; a long topic is cut to 80 characters', () => {
    const parsed = parseFindings({
      summary: 'x',
      findings: [finding({ topic: '   ' }), finding({ topic: 'T'.repeat(200) })],
    });
    expect(parsed.findings[0].topic).toBe('2. Solução BBU');
    expect(parsed.findings[1].topic).toHaveLength(80);
  });

  it('keeps at most 60 findings', () => {
    const many = Array.from({ length: 75 }, (_, i) => finding({ problem: `p${i}` }));
    const parsed = parseFindings({ summary: 'x', findings: many });
    expect(MAX_FINDINGS).toBe(60);
    expect(parsed.findings).toHaveLength(60);
    expect(parsed.findings[59].problem).toBe('p59');
  });

  it('trims texts, turns a blank premise into null and fits section/location in their columns', () => {
    const parsed = parseFindings({
      summary: '  Resumo.  ',
      findings: [
        finding({
          section: 'S'.repeat(300),
          location: 'L'.repeat(300),
          premise: '  ',
          problem: ' p ',
        }),
      ],
    });
    expect(parsed.summary).toBe('Resumo.');
    const f = parsed.findings[0];
    expect(f.premise).toBeNull();
    expect(f.problem).toBe('p');
    expect(f.section.length).toBeLessThanOrEqual(120);
    expect(f.location.length).toBeLessThanOrEqual(200);
  });
});
