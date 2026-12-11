import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value;

/** A folder name: no path separators, not "." or "..", nothing the file systems refuse. */
const FOLDER_NAME = /^(?!\.{1,2}$)[^/\\:*?"<>|]+$/;
const FOLDER_NAME_MESSAGE = 'Nome de pasta inválido (sem / \\ : * ? " < > |).';

export class AuxFolderQuery {
  /** The folder to open; empty = the project's root. */
  @IsOptional()
  @IsUUID()
  folderId?: string;
}

export class CreateAuxFolderDto {
  @IsUUID()
  projectId: string;

  /** Folder it goes in (null = the project's root). */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  parentId?: string | null;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Informe o nome da pasta.' })
  @MaxLength(120, { message: 'Nome de pasta longo demais (máximo de 120 caracteres).' })
  @Matches(FOLDER_NAME, { message: FOLDER_NAME_MESSAGE })
  name: string;
}

/**
 * A folder dragged from the computer: the chain of folder names from `parentId` down; the ones
 * that exist already (same name, any case) are reused, the others are created.
 */
export class EnsureAuxPathDto {
  @IsUUID()
  projectId: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  parentId?: string | null;

  @Transform(trimEach)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30, { message: 'Pastas aninhadas demais (máximo de 30 níveis).' })
  @IsString({ each: true })
  @MinLength(1, { each: true, message: 'Nome de pasta vazio.' })
  @MaxLength(120, { each: true, message: 'Nome de pasta longo demais (máximo de 120 caracteres).' })
  @Matches(FOLDER_NAME, { each: true, message: FOLDER_NAME_MESSAGE })
  path: string[];
}

export class RenameAuxFolderDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Informe o nome da pasta.' })
  @MaxLength(120, { message: 'Nome de pasta longo demais (máximo de 120 caracteres).' })
  @Matches(FOLDER_NAME, { message: FOLDER_NAME_MESSAGE })
  name: string;
}
