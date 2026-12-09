import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { DependencyTrigger } from '../entities/project.entities';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class PipelineItemDto {
  @IsUUID('4', { message: 'Documento inválido.' })
  deliverableTypeId: string;

  @Type(() => Number)
  @IsInt({ message: 'SLA deve ser um número inteiro de dias úteis.' })
  @Min(1, { message: 'SLA mínimo de 1 dia útil.' })
  @Max(365)
  slaBusinessDays: number;

  /** Paid per client-approved document, in cents. Omitted keeps the current value (0 when new). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Valor inválido.' })
  @Min(0, { message: 'O valor não pode ser negativo.' })
  @Max(100_000_000, { message: 'Valor acima do limite.' })
  priceCents?: number;

  /**
   * AI pre-review on for this document. Omitted keeps the current value; a new item is born on
   * for PRE-SOLUCAO and PPI, off for the others.
   */
  @IsOptional()
  @IsBoolean()
  aiReviewEnabled?: boolean;
}

export class PipelineDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'O pipeline precisa de ao menos um documento.' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PipelineItemDto)
  items: PipelineItemDto[];
}

export class CreateProjectDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do projeto.' })
  @MaxLength(120)
  name: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o apelido (é o que o parceiro vê em projetos confidenciais).' })
  @MaxLength(80)
  nickname: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o cliente.' })
  @MaxLength(120)
  clientName: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  vendorName?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  startDate?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  endDate?: string | null;

  @IsOptional()
  @IsBoolean()
  confidential?: boolean;

  @IsOptional()
  @IsEnum(DependencyTrigger, { message: 'Gatilho de dependência inválido.' })
  dependencyTrigger?: DependencyTrigger;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;

  /** Initial pipeline (ordered). Defaults to Pré-Solução → PPI when omitted. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PipelineItemDto)
  pipeline?: PipelineItemDto[];
}

export class UpdateProjectDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  nickname?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  clientName?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  vendorName?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  startDate?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  endDate?: string | null;

  @IsOptional()
  @IsBoolean()
  confidential?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsEnum(DependencyTrigger, { message: 'Gatilho de dependência inválido.' })
  dependencyTrigger?: DependencyTrigger;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;

  /** Report sheets the AI pre-review analyses (`*` at the end = prefix). */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Informe ao menos uma aba do relatório.' })
  @ArrayMaxSize(30)
  @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => trim({ value: v })) : value))
  @IsString({ each: true })
  @MinLength(1, { each: true, message: 'Nome de aba vazio.' })
  @MaxLength(80, { each: true })
  aiReportSheets?: string[];
}

export class TargetDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Meta no formato AAAA-MM.' })
  month: string;
}

export class NamedItemDto {
  @IsOptional()
  @IsUUID('4')
  id?: string;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Texto obrigatório.' })
  @MaxLength(240)
  label: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class NamedListDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => NamedItemDto)
  items: NamedItemDto[];
}
