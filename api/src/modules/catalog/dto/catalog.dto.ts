import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { AI_FILE_EXTENSIONS } from '../../ai-admin/ai-admin.rules';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

const lowerList = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v))
    : value;
const trimList = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value;

/** Fields of the "Pré-revisão da IA" area of a document type (all optional). */
class AiTypeFields {
  @IsOptional()
  @IsBoolean()
  aiReviewCapable?: boolean;

  @IsOptional()
  @IsArray()
  @Transform(lowerList)
  @IsIn(AI_FILE_EXTENSIONS as readonly string[], { each: true, message: 'Extensão não permitida.' })
  @ArrayUnique({ message: 'Extensões repetidas.' })
  aiFileExtensions?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30, { message: 'No máximo 30 abas.' })
  @Transform(trimList)
  @IsString({ each: true })
  @MinLength(1, { each: true, message: 'Nome de aba vazio.' })
  @MaxLength(60, { each: true, message: 'Nome de aba com até 60 caracteres.' })
  @ArrayUnique((v: string) => String(v).toLowerCase(), { message: 'Abas repetidas.' })
  aiReportSheets?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000, { message: 'Descrição com até 4000 caracteres.' })
  aiDocumentDescription?: string | null;
}

export class ScopeDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do escopo.' })
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateScopeDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do escopo.' })
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class DeliverableTypeDto extends AiTypeFields {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9-]{2,20}$/, {
    message: 'Código com 2 a 20 letras maiúsculas, números ou hífen (vai no nome do arquivo).',
  })
  code: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do documento.' })
  @MaxLength(80)
  name: string;
}

export class UpdateDeliverableTypeDto extends AiTypeFields {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class HolidayDto {
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  date: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do feriado.' })
  @MaxLength(80)
  name: string;
}

export class SettingsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @Transform(({ value }) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => String(v).trim().toLowerCase().replace(/^\./, '')))].filter(
          Boolean,
        )
      : value,
  )
  @Matches(/^[a-z0-9]{1,10}$/, { each: true, message: 'Extensão inválida.' })
  allowedExtensions?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  deadlineWarningDays?: number;

  @IsOptional()
  @IsBoolean()
  dailyDigestEnabled?: boolean;
}
