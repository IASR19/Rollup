import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const digitsOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const d = value.replace(/\D/g, '');
  return d === '' ? null : d;
};
const email = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const DOCUMENT_RULE = /^(\d{11}|\d{14})$/;
const DOCUMENT_MESSAGE = 'Informe um CNPJ (14 dígitos) ou CPF (11 dígitos).';

/** Executor + login in one step: the person receives an access link to set the password. */
export class CreatePartnerDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do executor.' })
  @MaxLength(120)
  name: string;

  @Transform(email)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  email: string;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(DOCUMENT_RULE, { message: DOCUMENT_MESSAGE })
  document?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Empresa inválida.' })
  companyId?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(30)
  contactPhone?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class UpdatePartnerDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do executor.' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(email)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  email?: string;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(DOCUMENT_RULE, { message: DOCUMENT_MESSAGE })
  document?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Empresa inválida.' })
  companyId?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(30)
  contactPhone?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CreateCompanyDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome da empresa.' })
  @MaxLength(160)
  name: string;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\d{14}$/, { message: 'Informe um CNPJ com 14 dígitos.' })
  document?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class UpdateCompanyDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome da empresa.' })
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\d{14}$/, { message: 'Informe um CNPJ com 14 dígitos.' })
  document?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
