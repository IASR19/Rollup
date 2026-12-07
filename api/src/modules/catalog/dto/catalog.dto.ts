import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ScopeDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do escopo.' })
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateScopeDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do escopo.' })
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class DeliverableTypeDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9-]{2,20}$/, {
    message: 'Código com 2 a 20 letras maiúsculas, números ou hífen (vai no nome do arquivo).',
  })
  code: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do documento.' })
  @MaxLength(80)
  name: string;
}

export class UpdateDeliverableTypeDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class HolidayDto {
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  date: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Informe o nome do feriado.' })
  @MaxLength(80)
  name: string;
}

export class SettingsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @Transform(({ value }) =>
    Array.isArray(value)
      ? [...new Set(value.map((v) => String(v).trim().toLowerCase().replace(/^\./, '')))].filter(
          Boolean,
        )
      : value,
  )
  @Matches(/^[a-z0-9]{1,10}$/, { each: true, message: 'Extensão inválida.' })
  allowedExtensions?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  deadlineWarningDays?: number;

  @IsOptional()
  @IsBoolean()
  dailyDigestEnabled?: boolean;
}
