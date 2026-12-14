import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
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

/** Uploads that belong to a project instead of a site. */
const PROJECT_PURPOSES: string[] = ['PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC'];

/** 2 GB per file (spec). */
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

export class StartUploadDto {
  @IsIn([
    'INPUT_PACKAGE',
    'SUBMISSION',
    'REVIEW_ATTACHMENT',
    'PREMISES',
    'CHAT_ATTACHMENT',
    'AUX_DOC',
    'PMO_NOTE',
  ])
  purpose:
    | 'INPUT_PACKAGE'
    | 'SUBMISSION'
    | 'REVIEW_ATTACHMENT'
    | 'PREMISES'
    | 'CHAT_ATTACHMENT'
    | 'AUX_DOC'
    | 'PMO_NOTE';

  /** Premises document, Rollup Bot attachment or auxiliary document: the project it belongs to. */
  @ValidateIf((o: StartUploadDto) => PROJECT_PURPOSES.includes(o.purpose))
  @IsUUID()
  projectId?: string;

  /** Auxiliary document: the folder it goes in (empty = the project's root). */
  @IsOptional()
  @ValidateIf((o: StartUploadDto, v) => o.purpose === 'AUX_DOC' && v !== null)
  @IsUUID()
  folderId?: string | null;

  @ValidateIf((o: StartUploadDto) => o.purpose === 'INPUT_PACKAGE')
  @IsUUID()
  siteId?: string;

  /** Required except for the input package (narrows the file to one task of the site), premises and chat files. */
  @ValidateIf((o: StartUploadDto) =>
    PROJECT_PURPOSES.includes(o.purpose) || o.purpose === 'PMO_NOTE'
      ? false
      : o.purpose !== 'INPUT_PACKAGE' || (o.activityId !== undefined && o.activityId !== null),
  )
  @IsUUID()
  activityId?: string | null;

  /** Input package: attachment field of the project ("Projeto antigo", "TSSR"…); empty = "Outros". */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  fieldId?: string | null;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200, { message: 'Nome de arquivo longo demais (máximo de 200 caracteres).' })
  fileName: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'O arquivo está vazio.' })
  @Max(MAX_FILE_BYTES, { message: 'O arquivo passa de 2 GB.' })
  size: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^[\w.+-]+\/[\w.+-]+$/, { message: 'Tipo de arquivo inválido.' })
  contentType?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

export class PartNumbersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(10000, { each: true })
  partNumbers: number[];
}

export class CompletedPartDto {
  @IsInt()
  @Min(1)
  @Max(10000)
  partNumber: number;

  @IsString()
  @MaxLength(200)
  etag: string;
}

export class CompleteUploadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => CompletedPartDto)
  parts: CompletedPartDto[];
}
