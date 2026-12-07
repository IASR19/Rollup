import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { PartnerKind } from '../entities/partner.entity';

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

export class CreatePartnerDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do parceiro.' })
  @MaxLength(160)
  name: string;

  @IsEnum(PartnerKind, { message: 'Tipo de parceiro inválido.' })
  kind: PartnerKind;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(/^(\d{11}|\d{14})$/, { message: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).' })
  document?: string | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() || null : value,
  )
  @ValidateIf((_, v) => v !== null)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  contactEmail?: string | null;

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
  @MinLength(2, { message: 'Informe o nome do parceiro.' })
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsEnum(PartnerKind, { message: 'Tipo de parceiro inválido.' })
  kind?: PartnerKind;

  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(/^(\d{11}|\d{14})$/, { message: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).' })
  document?: string | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() || null : value,
  )
  @ValidateIf((_, v) => v !== null)
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  contactEmail?: string | null;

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
