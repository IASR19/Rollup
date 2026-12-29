import { IntersectionType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  ValidationOptions,
} from 'class-validator';

import { PaginationDto } from '../../../common/dto/pagination.dto';
import { CHAT_AUDIENCES, type ChatAudience } from '../../chat/chat-access';
import type { PriceTable } from '../ai-admin.rules';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MODEL_KEY = /^claude-[a-z0-9-]{1,50}$/;
const PRICE_FIELDS = [
  'inputMicroUsd',
  'cacheWriteMicroUsd',
  'cacheReadMicroUsd',
  'outputMicroUsd',
] as const;
const PRICE_MAX = 1_000_000_000;
const MAX_PRICED_MODELS = 30;

/** Trims; empty strings become null. */
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

/** Collapses inner spaces and trims. */
const squash = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value;

/** True when `value` is a price table: `claude-…` keys, four integer prices in 0..1e9 each. */
export function isPriceTable(value: unknown): value is PriceTable {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_PRICED_MODELS) return false;
  return entries.every(([model, price]) => {
    if (!MODEL_KEY.test(model)) return false;
    if (!price || typeof price !== 'object' || Array.isArray(price)) return false;
    const keys = Object.keys(price);
    if (keys.length !== PRICE_FIELDS.length) return false;
    return PRICE_FIELDS.every((f) => {
      const n = (price as Record<string, unknown>)[f];
      return Number.isInteger(n) && (n as number) >= 0 && (n as number) <= PRICE_MAX;
    });
  });
}

function IsPriceTable(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isPriceTable',
      validator: {
        validate: (value) => isPriceTable(value),
        defaultMessage: () =>
          'Tabela de preços inválida: cada modelo (claude-…) precisa dos quatro preços, inteiros de 0 a 1.000.000.000.',
      },
    },
    options,
  );
}

export class OverviewQuery {
  @IsOptional()
  @Matches(MONTH, { message: 'Mês inválido (use AAAA-MM).' })
  month?: string;
}

/** Filters shared by the effectiveness list and the rankings (period over `finished_at`, São Paulo dates). */
export class AiFilterQuery {
  @IsOptional()
  @IsUUID()
  typeId?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;

  /** `none`: executors without a company at the time of the analysis. */
  @IsOptional()
  @ValidateIf((o: AiFilterQuery) => o.companyId !== 'none')
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsUUID()
  partnerId?: string;
}

export class EffectivenessQuery extends IntersectionType(AiFilterQuery, PaginationDto) {}

export const RANKING_KINDS = ['topics', 'worst', 'best'] as const;
export type RankingKind = (typeof RANKING_KINDS)[number];

export class RankingsQuery extends AiFilterQuery {
  @IsIn(RANKING_KINDS)
  kind: RankingKind;
}

/** May be left out, but not null: these columns are NOT NULL. */
const IfSent = () => ValidateIf((_, value) => value !== undefined);

export class UpdateAiSettingsDto {
  @IfSent()
  @IsString()
  @MaxLength(60)
  model?: string;

  /** Replaces the whole table. */
  @IfSent()
  @IsPriceTable()
  prices?: PriceTable;

  /** null clears the rate. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0.0001)
  @Max(99.9999)
  usdBrlRate?: number | null;

  @IfSent()
  @IsInt()
  @Min(1)
  @Max(50)
  rankingMinDocs?: number;

  /** Rollup Bot: questions per person per day. */
  @IfSent()
  @IsInt()
  @Min(1)
  @Max(500)
  chatDailyLimit?: number;

  /** Who has the Rollup Bot (superadmins always do). */
  @IfSent()
  @IsIn(CHAT_AUDIENCES)
  chatAudience?: ChatAudience;
}

export class CreateTopupDto {
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  date: string;

  @IsInt({ message: 'Informe o valor em micro-dólares (inteiro).' })
  @Min(1)
  @Max(1_000_000_000_000)
  amountMicroUsd: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(200)
  note?: string | null;
}

export class DeleteTopupDto {
  @Transform(trimOrNull)
  @IsString({ message: 'Informe o motivo da exclusão.' })
  @MinLength(3, { message: 'Informe o motivo da exclusão.' })
  @MaxLength(500)
  reason: string;
}

export class RenameTopicDto {
  @Transform(squash)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;
}

export class MergeTopicDto {
  @IsUUID()
  intoId: string;
}
