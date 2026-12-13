import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import { EMAIL_COLUMN_KEYS } from '../email-signal.rules';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** "a,b" or ["a","b"] → ["a","b"] (query strings carry lists as comma-separated text). */
const list = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : value;

export class EmailTemplateDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Informe o assunto.' })
  @MaxLength(300)
  subject: string;

  @IsString()
  @MinLength(1, { message: 'Informe o corpo do e-mail.' })
  @MaxLength(10000)
  body: string;

  @IsArray()
  @ArrayMaxSize(50)
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => String(v).trim().toLowerCase()))].filter(Boolean)
      : value,
  )
  @IsEmail({}, { each: true, message: 'E-mail de cópia inválido.' })
  cc: string[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha ao menos uma coluna.' })
  @ArrayUnique({ message: 'Coluna repetida.' })
  @IsIn(EMAIL_COLUMN_KEYS, { each: true, message: 'Coluna desconhecida.' })
  columns: string[];
}

/** Whose demand and which tasks: by task or by site (bulk assign on the site list). */
export class SignalQuery {
  @IsUUID('all')
  partnerId: string;

  @IsOptional()
  @Transform(list)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  activityIds?: string[];

  @IsOptional()
  @Transform(list)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  siteIds?: string[];

  /** With siteIds: only that step of the pipeline. */
  @IsOptional()
  @IsUUID('all')
  projectDeliverableId?: string;
}

/** "Reporte diário" to the client: one project, one day (São Paulo). */
export class ClientReportQuery {
  @IsUUID('all')
  projectId: string;

  /** YYYY-MM-DD (a real day: 2026-02-30 is refused); today when left out. */
  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inválida.' })
  date?: string;
}
