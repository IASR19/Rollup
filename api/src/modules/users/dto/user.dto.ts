import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { UserRole } from '../../../common/types/cls-user';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
export const PASSWORD_MESSAGE = 'A senha deve ter ao menos 8 caracteres, com letras e números.';

/** Users are created without a password: they receive an access link to define it. */
export class CreateUserDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome.' })
  @MaxLength(120)
  name: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  email: string;

  @IsEnum(UserRole, { message: 'Perfil inválido.' })
  role: UserRole;

  /** Required when role = PARTNER; must be empty otherwise. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Parceiro inválido.' })
  partnerId?: string | null;
}

export class UpdateUserDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome.' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(UserRole, { message: 'Perfil inválido.' })
  role?: UserRole;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Parceiro inválido.' })
  partnerId?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class AcceptAccessDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token: string;

  @IsString()
  @MaxLength(200)
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;
}
