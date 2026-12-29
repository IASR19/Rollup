import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import { REPORT_COLUMN_KEYS } from '../client-report.rules';
import {
  EMAIL_COLUMN_KEYS,
  EMAIL_TEMPLATE_KINDS,
  type EmailTemplateKind,
} from '../email-signal.rules';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** "a,b" or ["a","b"] → ["a","b"] (query strings carry lists as comma-separated text). */
const list = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : value;

/** Lower-case, trimmed and without repeats (the list is typed as free text on the screen). */
const emails = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? [...new Set(value.map((v) => String(v).trim().toLowerCase()))].filter(Boolean)
    : value;

/** Which of the project's e-mails: the executor's demand (default) or the report to the client. */
export class TemplateKindQuery {
  @IsOptional()
  @IsIn(EMAIL_TEMPLATE_KINDS, { message: 'Tipo de e-mail desconhecido.' })
  kind?: EmailTemplateKind;
}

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

  /** Recipients of the report to the client (the demand goes to the executor's own e-mail). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Transform(emails)
  @IsEmail({}, { each: true, message: 'E-mail de destinatário inválido.' })
  to?: string[];

  @IsArray()
  @ArrayMaxSize(50)
  @Transform(emails)
  @IsEmail({}, { each: true, message: 'E-mail de cópia inválido.' })
  cc: string[];

  /** Keys of the kind's table (the service checks them against the kind). */
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha ao menos uma coluna.' })
  @ArrayUnique({ message: 'Coluna repetida.' })
  @IsIn([...new Set([...EMAIL_COLUMN_KEYS, ...REPORT_COLUMN_KEYS])], {
    each: true,
    message: 'Coluna desconhecida.',
  })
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

/** "Reporte diário" to the client: the project's tasks not reported yet, and its past reports. */
export class ClientReportQuery {
  @IsUUID('all')
  projectId: string;
}

/** One report already made. */
export class ClientReportBatchDto extends ClientReportQuery {
  @IsUUID('all')
  reportId: string;
}

/** The tasks of a new report. */
export class ClientReportTasksDto extends ClientReportQuery {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha ao menos uma atividade.' })
  @ArrayMaxSize(2000)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  activityIds: string[];
}
