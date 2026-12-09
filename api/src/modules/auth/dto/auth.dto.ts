import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(180)
  email: string;

  @IsString()
  @MinLength(1, { message: 'Informe a senha.' })
  @MaxLength(200)
  password: string;

  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class SessionUserDto {
  id: string;
  name: string;
  email: string;
  role: string;
  partner: { id: string; name: string } | null;
  /** An ADMIN flagged as superadmin: manages the AI and creates projects. */
  superAdmin: boolean;
  /** The password was set by the admin: the app sends the person to "Trocar senha". */
  mustChangePassword: boolean;
  /** The guided tour already opened once for this person (it opens by itself only the first time). */
  tutorialSeen: boolean;
}

export class SessionResponseDto {
  accessToken: string;
  user: SessionUserDto;
}
