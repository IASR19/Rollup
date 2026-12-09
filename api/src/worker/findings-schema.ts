import { cleanTopic, type TokenUsage, type UsagePart } from '../modules/ai-admin/ai-admin.rules';

/** Why an AI review could not be used. The worker retries it (Task 7); it never reaches the user. */
export type AiReviewErrorReason =
  'REFUSAL' | 'MAX_TOKENS' | 'STOP_REASON' | 'INVALID_OUTPUT' | 'TIMEOUT';

export class AiReviewError extends Error {
  constructor(
    readonly reason: AiReviewErrorReason,
    message: string,
    /** Tokens and model of the response, when one arrived (not on TIMEOUT). */
    readonly usage?: TokenUsage,
    readonly model?: string,
    /** The same tokens per attempt, each with its model (a fallback mid-answer has two). */
    readonly parts?: UsagePart[],
  ) {
    super(message);
    this.name = 'AiReviewError';
  }
}

export type FindingSeverity = 'IMPORTANT' | 'RECOMMENDED';

export interface ParsedFinding {
  severity: FindingSeverity;
  /** Section of the premises ("2. Solução BBU"…) or `SCOPE_SECTION`. */
  section: string;
  /** Short, site-independent label of the kind of error (max `TOPIC_MAX`). */
  topic: string;
  /** Sheet/page of the document. */
  location: string;
  problem: string;
  /** Excerpt of the premise; null in the task scope section. */
  premise: string | null;
  suggestion: string;
}

export interface ParsedReview {
  summary: string;
  findings: ParsedFinding[];
}

/** Divergences between the document and the task scope (§6.5, layer 1): always IMPORTANT. */
export const SCOPE_SECTION = 'Escopo da tarefa';
export const MAX_FINDINGS = 60;
/** Column sizes of `ai_review_findings`. */
const SECTION_MAX = 120;
const LOCATION_MAX = 200;

const SEVERITIES: readonly FindingSeverity[] = ['IMPORTANT', 'RECOMMENDED'];

/**
 * Structured output of the review (`output_config.format`). Kept within what structured outputs
 * accept: every object closed and fully required; limits (60 findings, column sizes) are applied by
 * `parseFindings`, not by the schema.
 */
export const FINDINGS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Visão geral da pré-revisão em 1 a 3 frases, em português.',
    },
    findings: {
      type: 'array',
      description:
        'Sugestões de correção, das importantes para as recomendadas. Vazia se não há nada.',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: [...SEVERITIES] },
          section: {
            type: 'string',
            description: `Seção das premissas, como escrita nelas (ex.: "2. Solução BBU"), ou "${SCOPE_SECTION}".`,
          },
          topic: {
            type: 'string',
            description:
              'Rótulo curto (até 80 caracteres) do tipo de erro, válido para qualquer site; sem sigla, código, endereço ou nomes. Reaproveite um tema já usado quando for o mesmo erro.',
          },
          location: {
            type: 'string',
            description:
              'Onde está no documento: aba e página (Pré-Solução) ou página/prancha (PPI).',
          },
          problem: { type: 'string', description: 'O que está no documento e por que diverge.' },
          premise: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            description:
              'Trecho da premissa que sustenta a sugestão; null na seção do escopo da tarefa.',
          },
          suggestion: { type: 'string', description: 'Como corrigir, de forma objetiva.' },
        },
        required: ['severity', 'section', 'topic', 'location', 'problem', 'premise', 'suggestion'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'findings'],
  additionalProperties: false,
} as const;

function invalid(message: string): never {
  throw new AiReviewError('INVALID_OUTPUT', message);
}

function text(v: unknown, field: string, index: number): string {
  if (typeof v !== 'string') invalid(`finding ${index}: ${field} is not a string`);
  return v.trim();
}

function fit(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Validates the model's JSON and normalises it: texts trimmed, blank premise → null, scope
 * divergences forced to IMPORTANT with premise null (§6.5), section/location cut to their
 * columns, at most 60 findings (the rest is dropped).
 *
 * Anything outside the schema (wrong type, unknown severity) → `AiReviewError`. A finding whose
 * section, location, problem or suggestion is blank is useless to the executor and is dropped on
 * its own; but if the model returned findings and every one of them is blank, the whole review is
 * rejected — accepting it would read as "no suggestions" and trigger the automatic delivery.
 */
export function parseFindings(raw: unknown): ParsedReview {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid('review is not an object');
  const obj = raw as Record<string, unknown>;
  if (typeof obj.summary !== 'string') invalid('summary is not a string');
  if (!Array.isArray(obj.findings)) invalid('findings is not a list');

  const all = obj.findings.map((item: unknown, i): ParsedFinding | null => {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      invalid(`finding ${i} is not an object`);
    const f = item as Record<string, unknown>;
    if (!SEVERITIES.includes(f.severity as FindingSeverity))
      invalid(`finding ${i}: unknown severity`);
    if (f.premise !== null && typeof f.premise !== 'string') invalid(`finding ${i}: premise`);

    let section = text(f.section, 'section', i);
    const topic = text(f.topic, 'topic', i);
    const location = text(f.location, 'location', i);
    const problem = text(f.problem, 'problem', i);
    const suggestion = text(f.suggestion, 'suggestion', i);
    if (!section || !location || !problem || !suggestion) return null;

    const isScope = section.toLowerCase() === SCOPE_SECTION.toLowerCase();
    if (isScope) section = SCOPE_SECTION;
    const premise = !isScope && typeof f.premise === 'string' ? f.premise.trim() || null : null;

    return {
      severity: isScope ? 'IMPORTANT' : (f.severity as FindingSeverity),
      section: fit(section, SECTION_MAX),
      topic: cleanTopic(topic, section),
      location: fit(location, LOCATION_MAX),
      problem,
      premise,
      suggestion,
    };
  });

  const findings = all.filter((f): f is ParsedFinding => f !== null);
  if (all.length > 0 && findings.length === 0) invalid('every finding is blank');
  return { summary: obj.summary.trim(), findings: findings.slice(0, MAX_FINDINGS) };
}
