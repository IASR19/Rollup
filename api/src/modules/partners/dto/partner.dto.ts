import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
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
} from 'class-validator';

import { PASSWORD_MESSAGE, PASSWORD_RULE } from '../../users/dto/user.dto';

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

/**
 * Executor + login in one step: the login gets a temporary password (shown once to the admin) that
 * must be changed at the first sign-in.
 */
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

/** Shared sign-up link (admin). */
export class CreateSignupLinkDto {
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  label?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Empresa inválida.' })
  companyId?: string | null;

  /** Days the link stays valid. */
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'Validade mínima de 1 dia.' })
  @Max(90, { message: 'Validade máxima de 90 dias.' })
  days?: number;

  /** Maximum sign-ups through the link; empty = no limit (until it expires). */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1, { message: 'O limite deve ser de pelo menos 1 cadastro.' })
  @Max(1000)
  maxUses?: number | null;
}

/** Public sign-up through a shared link: the person creates their own executor and login. */
export class SignupDto {
  @IsString()
  @MinLength(10)
  @MaxLength(64)
  token: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o seu nome.' })
  @MaxLength(120)
  name: string;

  @Transform(email)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  email: string;

  @IsString()
  @MaxLength(200)
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(DOCUMENT_RULE, { message: DOCUMENT_MESSAGE })
  document?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(30)
  contactPhone?: string | null;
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

/** The projects the admin gives the executor access to (the whole set: what is left out is unlinked). */
export class SetPartnerProjectsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  projectIds: string[];
}

export class LinkProjectExecutorsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  partnerIds: string[];
}
