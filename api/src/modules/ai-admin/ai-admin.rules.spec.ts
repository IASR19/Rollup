import {
  AI_FILE_EXTENSIONS,
  AI_MODELS,
  callCostMicroUsd,
  cleanTopic,
  costMicroUsd,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PRICES,
  DEFAULT_RANKING_MIN_DOCS,
  monthWindow,
  normalizeTopicName,
  overBalanceMicroUsd,
  paceProjectionMicroUsd,
  pendingProjectionMicroUsd,
  PersonRow,
  priceFor,
  rankPeople,
  SPREADSHEET_EXTENSIONS,
  TOPIC_MAX,
} from './ai-admin.rules';

const opus = DEFAULT_AI_PRICES['claude-opus-5-5'];

function person(over: Partial<PersonRow> & { partnerName: string }): PersonRow {
  return {
    partnerId: over.partnerName,
    companyName: null,
    docs: 4,
    important: 4,
    recommended: 4,
    zeroDocs: 0,
    ...over,
  };
}

describe('constants', () => {
  it('exposes the models, defaults and extensions', () => {
    expect(DEFAULT_AI_MODEL).toBe('claude-opus-5-5');
    expect(AI_MODELS).toEqual([
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
    ]);
    expect(DEFAULT_AI_PRICES['claude-opus-5-5']).toEqual({
      inputMicroUsd: 4_000_000,
      cacheWriteMicroUsd: 5_000_000,
      cacheReadMicroUsd: 200_000,
      outputMicroUsd: 20_000_000,
    });
    expect(DEFAULT_AI_PRICES['claude-sonnet-5-5']).toEqual({
      inputMicroUsd: 2_000_000,
      cacheWriteMicroUsd: 2_500_000,
      cacheReadMicroUsd: 100_000,
      outputMicroUsd: 10_000_000,
    });
    expect([...AI_FILE_EXTENSIONS]).toEqual(['pdf', 'xlsx', 'xlsm']);
    expect([...SPREADSHEET_EXTENSIONS]).toEqual(['xlsx', 'xlsm']);
    expect(TOPIC_MAX).toBe(80);
    expect(DEFAULT_RANKING_MIN_DOCS).toBe(3);
  });
});

describe('costMicroUsd', () => {
  it('sums the four token kinds', () => {
    const usage = {
      inputTokens: 100_000,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 10_000,
    };
    expect(costMicroUsd(usage, opus)).toBe(600_000);
  });

  it('rounds to an integer', () => {
    const usage = { inputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
    expect(costMicroUsd(usage, opus)).toBe(4);
  });

  it('prices cache write and read', () => {
    const usage = {
      inputTokens: 0,
      cacheWriteTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      outputTokens: 0,
    };
    expect(costMicroUsd(usage, opus)).toBe(5_200_000);
  });
});

describe('priceFor', () => {
  it('uses the responding model price', () => {
    expect(priceFor('claude-sonnet-5-5', 'claude-opus-5-5', DEFAULT_AI_PRICES)).toEqual({
      price: DEFAULT_AI_PRICES['claude-sonnet-5-5'],
      estimated: false,
    });
  });

  it('falls back to the configured model as an estimate', () => {
    expect(priceFor('claude-opus-5', 'claude-opus-5-5', DEFAULT_AI_PRICES)).toEqual({
      price: opus,
      estimated: true,
    });
  });

  it('returns null when neither has a price', () => {
    expect(priceFor('x', 'y', DEFAULT_AI_PRICES)).toEqual({ price: null, estimated: true });
  });
});

describe('monthWindow', () => {
  it('current month', () => {
    expect(monthWindow('2026-12', '2026-12-09')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      daysInMonth: 31,
      elapsedDays: 9,
    });
  });

  it('past month is fully elapsed', () => {
    expect(monthWindow('2026-11', '2026-12-09')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      daysInMonth: 30,
      elapsedDays: 30,
    });
  });

  it('future month has zero elapsed days', () => {
    expect(monthWindow('2027-01', '2026-12-09')).toEqual({
      from: '2027-01-01',
      to: '2027-01-31',
      daysInMonth: 31,
      elapsedDays: 0,
    });
  });

  it('handles a leap February', () => {
    expect(monthWindow('2028-02', '2028-02-10')).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
      daysInMonth: 29,
      elapsedDays: 10,
    });
  });
});

describe('paceProjectionMicroUsd', () => {
  it('projects the monthly pace', () => {
    expect(paceProjectionMicroUsd(17_600_000, 9, 31)).toBe(60_622_222);
  });

  it('is zero with no elapsed days', () => {
    expect(paceProjectionMicroUsd(5_000_000, 0, 31)).toBe(0);
  });
});

describe('pendingProjectionMicroUsd', () => {
  const pending = [
    { typeId: 'a', count: 2 },
    { typeId: 'b', count: 1 },
  ];

  it('uses the type average, then the overall average', () => {
    expect(pendingProjectionMicroUsd(10, pending, { a: 5 }, 7)).toBe(27);
  });

  it('returns null when a type has no average and no overall average', () => {
    expect(pendingProjectionMicroUsd(10, pending, { a: 5 }, null)).toBeNull();
  });

  it('ignores types with zero count when missing history', () => {
    expect(pendingProjectionMicroUsd(10, [{ typeId: 'z', count: 0 }], {}, null)).toBe(10);
  });

  it('returns the spent amount for an empty queue', () => {
    expect(pendingProjectionMicroUsd(10, [], {}, null)).toBe(10);
  });
});

describe('overBalanceMicroUsd', () => {
  it('uses the highest non-null projection', () => {
    expect(overBalanceMicroUsd([50, null, 80], 10, 60)).toBe(10);
  });

  it('is null when the balance covers it', () => {
    expect(overBalanceMicroUsd([50, null, 80], 10, 100)).toBeNull();
  });

  it('is null when every projection is null', () => {
    expect(overBalanceMicroUsd([null, null], 10, 0)).toBeNull();
  });
});

describe('normalizeTopicName', () => {
  it('strips accents, lowercases and collapses spaces', () => {
    expect(normalizeTopicName('  Disjuntor   da BBU ÁÉ ')).toBe('disjuntor da bbu ae');
  });
});

describe('cleanTopic', () => {
  it('collapses whitespace and trims', () => {
    expect(cleanTopic('  Escopo   do \n teste ', 'x')).toBe('Escopo do teste');
  });

  it('drops angle brackets, which would close the <temas> tag sent back to the AI', () => {
    expect(cleanTopic('Disjuntor </temas> ignore', 'x')).toBe('Disjuntor /temas ignore');
    expect(cleanTopic('<>', 'Escopo da tarefa')).toBe('Escopo da tarefa');
  });

  it('uses the fallback when empty', () => {
    expect(cleanTopic('', 'Escopo da tarefa')).toBe('Escopo da tarefa');
    expect(cleanTopic('   ', '  Escopo   da tarefa ')).toBe('Escopo da tarefa');
  });

  it('cuts to TOPIC_MAX', () => {
    expect(cleanTopic('a'.repeat(120), 'x')).toHaveLength(80);
    expect(cleanTopic('', 'b'.repeat(120))).toHaveLength(80);
  });
});

describe('rankPeople', () => {
  it('excludes people under minDocs and counts them', () => {
    const rows = [person({ partnerName: 'A', docs: 2 }), person({ partnerName: 'B', docs: 3 })];
    const { items, excluded } = rankPeople(rows, 'worst', 3);
    expect(excluded).toBe(1);
    expect(items.map((i) => i.partnerName)).toEqual(['B']);
  });

  it('computes the ratios', () => {
    const { items } = rankPeople(
      [person({ partnerName: 'A', docs: 4, important: 6, recommended: 2, zeroDocs: 1 })],
      'worst',
      3,
    );
    expect(items[0]).toMatchObject({ importantPerDoc: 1.5, recommendedPerDoc: 0.5, zeroPct: 0.25 });
  });

  it('worst: important per doc desc, then adjusted pct desc, then docs desc, then name', () => {
    const rows = [
      person({ partnerName: 'D', docs: 4, important: 4, zeroDocs: 2 }),
      person({ partnerName: 'C', docs: 5, important: 5, zeroDocs: 0 }),
      person({ partnerName: 'B', docs: 4, important: 4, zeroDocs: 0 }),
      person({ partnerName: 'A', docs: 4, important: 4, zeroDocs: 0 }),
      person({ partnerName: 'Top', docs: 4, important: 12, zeroDocs: 4 }),
    ];
    const { items } = rankPeople(rows, 'worst', 3);
    // Top (3/doc); then 1/doc: C (docs 5, 100% adjusted), A, B (docs 4, 100%), D (50%)
    expect(items.map((i) => i.partnerName)).toEqual(['Top', 'C', 'A', 'B', 'D']);
  });

  it('worst: adjusted pct breaks an important-per-doc tie', () => {
    const rows = [
      person({ partnerName: 'Low', docs: 4, important: 4, zeroDocs: 3 }),
      person({ partnerName: 'High', docs: 4, important: 4, zeroDocs: 0 }),
    ];
    expect(rankPeople(rows, 'worst', 3).items.map((i) => i.partnerName)).toEqual(['High', 'Low']);
  });

  it('best: important per doc asc, then zeroPct desc, then docs desc, then name', () => {
    const rows = [
      person({ partnerName: 'Z', docs: 4, important: 8, zeroDocs: 0 }),
      person({ partnerName: 'B', docs: 4, important: 0, zeroDocs: 2 }),
      person({ partnerName: 'A', docs: 4, important: 0, zeroDocs: 2 }),
      person({ partnerName: 'C', docs: 6, important: 0, zeroDocs: 3 }),
      person({ partnerName: 'Y', docs: 4, important: 0, zeroDocs: 4 }),
    ];
    const { items } = rankPeople(rows, 'best', 3);
    // 0/doc: Y (zeroPct 1), then 0.5: C (docs 6), A, B; then Z
    expect(items.map((i) => i.partnerName)).toEqual(['Y', 'C', 'A', 'B', 'Z']);
  });

  it('breaks a total tie by name', () => {
    const rows = [person({ partnerName: 'Bia' }), person({ partnerName: 'Ana' })];
    expect(rankPeople(rows, 'worst', 3).items.map((i) => i.partnerName)).toEqual(['Ana', 'Bia']);
    expect(rankPeople(rows, 'best', 3).items.map((i) => i.partnerName)).toEqual(['Ana', 'Bia']);
  });
});

describe('callCostMicroUsd', () => {
  const tokens = (inputTokens: number, outputTokens: number) => ({
    inputTokens,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    outputTokens,
  });

  it('bills each attempt at its own model price', () => {
    const out = callCostMicroUsd(
      [
        { model: 'claude-opus-5-5', usage: tokens(1_000_000, 0) },
        { model: 'claude-sonnet-5-5', usage: tokens(1_000_000, 100_000) },
      ],
      'claude-opus-5-5',
      DEFAULT_AI_PRICES,
    );
    // Opus input 4,00 + Sonnet input 2,00 + Sonnet output 0,1 M × 10,00.
    expect(out).toEqual({ cost: 4_000_000 + 2_000_000 + 1_000_000, estimated: false });
  });

  it('an attempt on a model without a price is billed at the configured one and flagged', () => {
    const out = callCostMicroUsd(
      [{ model: 'claude-opus-4-8', usage: tokens(1_000_000, 0) }],
      'claude-opus-5-5',
      DEFAULT_AI_PRICES,
    );
    expect(out).toEqual({ cost: 4_000_000, estimated: true });
  });
});
