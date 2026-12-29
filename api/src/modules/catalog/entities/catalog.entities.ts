import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { DEFAULT_AI_MODEL, DEFAULT_AI_PRICES, PriceTable } from '../../ai-admin/ai-admin.rules';

/** Type of work on a site (Site novo, Expansão, Capacidade, Swap, Modernização…). */
@Entity('scopes')
@Index('UQ_scopes_name', ['name'], { unique: true })
export class Scope extends BaseEntity {
  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}

/**
 * Text of a JSON value as Postgres normalizes jsonb (keys by length then bytes, ": " and ", "),
 * so the column default matches the database and the migration drift check stays clean.
 */
function jsonbText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonbText).join(', ')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort(
      (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0),
    );
    const body = keys.map(
      (k) => `${JSON.stringify(k)}: ${jsonbText((value as Record<string, unknown>)[k])}`,
    );
    return `{${body.join(', ')}}`;
  }
  return JSON.stringify(value);
}

/** Document produced for a site (TSSR, Pré-Solução, PPI, PDI…). Projects choose which apply. */
@Entity('deliverable_types')
@Index('UQ_deliverable_types_code', ['code'], { unique: true })
@Check(
  'CHK_deliverable_types_ai',
  "NOT ai_review_capable OR (cardinality(ai_file_extensions) > 0 AND length(btrim(coalesce(ai_document_description, ''))) > 0)",
)
@Check('CHK_deliverable_types_ai_ext', "ai_file_extensions <@ ARRAY['pdf','xlsx','xlsm']::text[]")
export class DeliverableType extends BaseEntity {
  /** Short uppercase code used in file names (<SITE>_<CODE>_REVnn). */
  @Column({ type: 'varchar', length: 20 })
  code: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  /** Whether the AI pre-review can be enabled for this type. */
  @Column({ name: 'ai_review_capable', type: 'boolean', default: false })
  aiReviewCapable: boolean;

  /** Extensions the AI can analyze for this type (subset of pdf/xlsx/xlsm). */
  @Column({ name: 'ai_file_extensions', type: 'text', array: true, default: () => `'{}'` })
  aiFileExtensions: string[];

  /** Report sheets analysed on spreadsheets (`*` at the end = prefix, case-insensitive). */
  @Column({ name: 'ai_report_sheets', type: 'text', array: true, default: () => `'{}'` })
  aiReportSheets: string[];

  /** Describes the document to the AI (goes into the prompt). */
  @Column({ name: 'ai_document_description', type: 'text', nullable: true })
  aiDocumentDescription: string | null;
}

/** National holidays (editable): business-day math for SLA skips them. */
@Entity('holidays')
export class Holiday {
  @PrimaryColumn({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;
}

/** Single-row platform settings. */
@Entity('app_settings')
@Check('CHK_app_settings_singleton', 'id = 1')
@Check('CHK_app_settings_warning_days', 'deadline_warning_days BETWEEN 0 AND 30')
@Check('CHK_app_settings_ranking_min', 'ai_ranking_min_docs BETWEEN 1 AND 50')
@Check('CHK_app_settings_chat_limit', 'ai_chat_daily_limit BETWEEN 1 AND 500')
export class AppSetting {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  /** Accepted upload extensions, lowercase without dot. */
  @Column({
    name: 'allowed_extensions',
    type: 'text',
    array: true,
    default: () => `'{xlsx,xlsm,pdf,dwg,zip,jpg,jpeg,png}'`,
  })
  allowedExtensions: string[];

  /** "Prazo vencendo" notice: days before the due date. */
  @Column({ name: 'deadline_warning_days', type: 'int', default: 2 })
  deadlineWarningDays: number;

  @Column({ name: 'daily_digest_enabled', type: 'boolean', default: true })
  dailyDigestEnabled: boolean;

  @Column({ name: 'ai_model', type: 'varchar', length: 60, default: DEFAULT_AI_MODEL })
  aiModel: string;

  /** Micro-dollars per million tokens, by model. */
  @Column({
    name: 'ai_prices',
    type: 'jsonb',
    default: () => `'${jsonbText(DEFAULT_AI_PRICES)}'`,
  })
  aiPrices: PriceTable;

  /** numeric comes back as string; the service converts. */
  @Column({ name: 'usd_brl_rate', type: 'numeric', precision: 10, scale: 4, nullable: true })
  usdBrlRate: string | null;

  @Column({ name: 'ai_ranking_min_docs', type: 'int', default: 3 })
  aiRankingMinDocs: number;

  /** Rollup Bot: questions a person may ask per day (São Paulo day). */
  @Column({ name: 'ai_chat_daily_limit', type: 'int', default: 30 })
  aiChatDailyLimit: number;

  /** Off: the Rollup Bot is gone for executors and admins; only superadmins keep it (spending). */
  @Column({ name: 'ai_chat_enabled', type: 'boolean', default: true })
  aiChatEnabled: boolean;

  /** With the chat on: off here, only the admins have it (the executors do not). */
  @Column({ name: 'ai_chat_partners', type: 'boolean', default: true })
  aiChatPartners: boolean;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
