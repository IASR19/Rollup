import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

import { ActivityState } from '../../pipeline/pipeline.rules';
import {
  BASE_STATES,
  BOARD_ROLES,
  BoardRole,
  COLUMN_REQUIREMENTS,
  ColumnRequirement,
  FIELD_TYPES,
  FieldType,
} from '../board.rules';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value;

export class AudienceDto {
  @IsArray()
  @ArrayUnique()
  @IsIn(BOARD_ROLES, { each: true, message: 'Perfil inválido.' })
  roles: BoardRole[];

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  userIds: string[];
}

export class ColumnFieldDto {
  @IsUUID()
  id: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Dê um nome a cada campo.' })
  @MaxLength(80)
  label: string;

  @IsIn(FIELD_TYPES, { message: 'Tipo de campo inválido.' })
  type: FieldType;

  @IsBoolean()
  required: boolean;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  options: string[];
}

export class BoardColumnDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Dê um título à coluna.' })
  @MaxLength(60)
  title: string;

  @IsIn(BASE_STATES, { message: 'Escolha a etapa do fluxo desta coluna.' })
  baseState: ActivityState;

  @IsDefined({ message: 'Diga quem pode colocar tarefas nesta coluna.' })
  @ValidateNested()
  @Type(() => AudienceDto)
  put: AudienceDto;

  @IsDefined({ message: 'Diga quem enxerga esta coluna.' })
  @ValidateNested()
  @Type(() => AudienceDto)
  view: AudienceDto;

  @IsDefined({ message: 'Diga quem pode mexer nas tarefas desta coluna.' })
  @ValidateNested()
  @Type(() => AudienceDto)
  take: AudienceDto;

  @IsArray()
  @ArrayUnique()
  @IsIn(COLUMN_REQUIREMENTS, { each: true })
  requires: ColumnRequirement[];

  @IsArray()
  @ArrayMaxSize(10, { message: 'No máximo 10 campos por coluna.' })
  @ArrayUnique((f: ColumnFieldDto) => f.id)
  @ValidateNested({ each: true })
  @Type(() => ColumnFieldDto)
  fields: ColumnFieldDto[];
}

export class BoardOrderDto {
  /** Every column of the project, in the new order (states and ids of created columns). */
  @IsArray()
  @ArrayMaxSize(60)
  @ArrayUnique()
  @IsString({ each: true })
  keys: string[];
}

export class CopyBoardDto {
  @IsUUID()
  fromProjectId: string;
}
