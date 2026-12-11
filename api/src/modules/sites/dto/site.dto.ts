import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { PaginationDto } from '../../../common/dto/pagination.dto';
import { ActivityState } from '../../pipeline/pipeline.rules';
import { EXECUTIVE_PROJECT, type ExecutiveProject } from '../../pmo/pmo.rules';
import { StructureType } from '../entities/site.entity';
import { UFS } from '../site-import.parser';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const bool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

export const SITE_SORTS = [
  'clientCode',
  'siteCode',
  'uf',
  'target',
  'demandReceivedAt',
  'stage',
] as const;

export class SiteListQuery extends PaginationDto {
  @IsUUID()
  projectId: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @IsOptional()
  @Transform(({ value }) => (value === 'none' ? 'none' : value))
  @ValidateIf((o: SiteListQuery) => o.targetId !== 'none')
  @IsUUID()
  targetId?: string;

  @IsOptional()
  @IsUUID()
  scopeId?: string;

  @IsOptional()
  @Transform(upper)
  @IsIn(UFS)
  uf?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  region?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  stage?: string;

  /** Sites with at least one activity of this company ("none" = some activity without company). */
  @IsOptional()
  @ValidateIf((o: SiteListQuery) => o.partnerId !== 'none')
  @IsUUID()
  partnerId?: string;

  /** Sites with at least one activity in this state. */
  @IsOptional()
  @IsEnum(ActivityState)
  state?: ActivityState;

  /** Filters `state` / `partnerId` / `overdue` to one deliverable of the pipeline. */
  @IsOptional()
  @IsUUID()
  projectDeliverableId?: string;

  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  overdue?: boolean;

  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  packageReady?: boolean;

  /** Sites whose PMTS waits for our Pré-Solução with this executive project mark. */
  @IsOptional()
  @IsIn(EXECUTIVE_PROJECT)
  executiveProject?: ExecutiveProject;

  @IsOptional()
  @IsIn(SITE_SORTS)
  sort?: (typeof SITE_SORTS)[number];

  @IsOptional()
  @IsIn(['asc', 'desc'])
  dir?: 'asc' | 'desc';
}

export class SiteDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Informe o código do cliente.' })
  @MaxLength(60)
  clientCode: string;

  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z0-9._-]{1,40}$/, {
    message: 'Sigla só aceita letras, números, ponto, hífen e sublinhado.',
  })
  siteCode: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(160)
  name?: string | null;

  @Transform(upper)
  @IsIn(UFS, { message: 'UF inválida.' })
  uf: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  city?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(80)
  region?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEnum(StructureType)
  structureType?: StructureType | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  towerOwner?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  scopeId?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  scopeDetail?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  targetId?: string | null;

  @IsOptional()
  @IsDateString({ strict: true })
  demandReceivedAt?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class CreateSiteDto extends SiteDto {
  @IsUUID()
  projectId: string;
}

export class UpdateSiteDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(60) clientCode?: string;
  @IsOptional() @Transform(upper) @Matches(/^[A-Z0-9._-]{1,40}$/) siteCode?: string;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(160) name?: string | null;
  @IsOptional() @Transform(upper) @IsIn(UFS) uf?: string;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(120) city?: string | null;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(80) region?: string | null;
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEnum(StructureType)
  structureType?: StructureType | null;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(120) towerOwner?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber() @Min(-90) @Max(90) latitude?:
    number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber() @Min(-180) @Max(180) longitude?:
    number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() scopeId?: string | null;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(2000) scopeDetail?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() targetId?: string | null;
  @IsOptional() @IsDateString({ strict: true }) demandReceivedAt?: string;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(2000) notes?: string | null;
}

export const BULK_ACTIONS = [
  'SET_FLOW',
  'RELEASE_DELIVERY',
  'SET_TARGET',
  'ASSIGN_PARTNER',
  'SET_DATES',
  'PACKAGE_READY',
  'PACKAGE_NOT_READY',
  'DELETE',
] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

export class BulkSitesDto {
  @IsUUID()
  projectId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione ao menos um site.' })
  @ArrayMaxSize(5000)
  @IsUUID('all', { each: true })
  siteIds: string[];

  @IsIn(BULK_ACTIONS)
  action: BulkAction;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  targetId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  partnerId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  projectDeliverableId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true })
  plannedDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true })
  replannedDate?: string | null;

  /** SET_FLOW: the step's situation in the flow of the selected sites. */
  @IsOptional()
  @IsIn(['ACTIVE', 'PRE_COMPLETED', 'NOT_APPLICABLE'])
  flowStatus?: 'ACTIVE' | 'PRE_COMPLETED' | 'NOT_APPLICABLE';
}

export class ImportSitesDto {
  @IsUUID()
  projectId: string;

  /** Rows already mapped to Rollup fields; `line` is the spreadsheet line, for the error report. */
  @IsArray()
  @ArrayMinSize(1, { message: 'A planilha não tem linhas.' })
  @ArrayMaxSize(5000, { message: 'Importe no máximo 5.000 linhas por vez.' })
  @IsObject({ each: true })
  rows: Record<string, unknown>[];

  /** Commit only: import the valid rows and skip the invalid ones. */
  @IsOptional()
  @IsBoolean()
  skipInvalid?: boolean;
}
