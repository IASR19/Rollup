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

  /** Superadmin (AI management and project creation): ADMIN only, set only by a superadmin. */
  @IsOptional()
  @IsBoolean()
  superAdmin?: boolean;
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

  /** Superadmin (AI management and project creation): ADMIN only, set only by a superadmin. */
  @IsOptional()
  @IsBoolean()
  superAdmin?: boolean;

  /** Notifications of an ADMIN (Usuários page); refused for the other roles. */
  @IsOptional()
  @IsBoolean()
  notifyDeliveries?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyDailyReport?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyWeeklyReport?: boolean;
}

/** Admin sets a new password for a user (sessions and pending links are revoked). */
export class SetPasswordDto {
  @IsString()
  @MaxLength(200)
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;
}

/** Own password change confirmed by the code e-mailed to the person. */
export class ConfirmPasswordChangeDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Informe o código de 6 dígitos enviado por e-mail.' })
  code: string;

  @IsString()
  @MaxLength(200)
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword: string;
}

/** Temporary password replaced by the person's own (first access). */
export class ChangePasswordDto {
  @IsString()
  @MinLength(1, { message: 'Informe a senha atual.' })
  @MaxLength(200)
  currentPassword: string;

  @IsString()
  @MaxLength(200)
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword: string;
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
