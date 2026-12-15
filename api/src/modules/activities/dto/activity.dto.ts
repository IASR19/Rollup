import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { ActivityState, TransitionAction } from '../../pipeline/pipeline.rules';

/** Most tasks assigned in one board selection. */
const BOARD_SELECTION_MAX = 3000;

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const bool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

/** Filters shared by the admin board and the partner's "Minhas atividades". */
export class ActivityListQuery {
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  projectDeliverableId?: string;

  @IsOptional()
  @IsUUID()
  deliverableTypeId?: string;

  @IsOptional()
  @Transform(({ value }) => (value === 'none' ? 'none' : value))
  @ValidateIf((o: ActivityListQuery) => o.partnerId !== 'none')
  @IsUUID()
  partnerId?: string;

  @IsOptional()
  @IsEnum(ActivityState)
  state?: ActivityState;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2)
  uf?: string;

  @IsOptional()
  @IsUUID()
  targetId?: string;

  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  overdue?: boolean;

  /** Only activities that need action now (A fazer / Em execução, rework included). */
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  open?: boolean;
}

export class ChecklistAnswerDto {
  @IsUUID()
  itemId: string;

  @IsBoolean()
  ok: boolean;
}

export class TransitionDto {
  @IsEnum(TransitionAction)
  action: TransitionAction;

  /** State the user saw; a different current state means someone acted meanwhile (409). */
  @IsEnum(ActivityState)
  expectedState: ActivityState;

  @IsOptional()
  @IsUUID()
  rejectionCategoryId?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  reason?: string | null;

  /** Internal review: one answer per active checklist item of the project for this document. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ChecklistAnswerDto)
  checklist?: ChecklistAnswerDto[];

  /** Client approval: executor of the next step of the site, when it has none yet. */
  @IsOptional()
  @IsUUID()
  nextPartnerId?: string | null;
}

export class ForecastDto {
  @Transform(trimOrNull)
  @ValidateIf((o: ForecastDto) => o.forecastDate !== null)
  @IsDateString({ strict: true })
  forecastDate: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

/** Admin planning of one activity. Omitted fields stay as they are; null clears a date. */
export class UpdateActivityDto {
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((o: UpdateActivityDto) => o.plannedDate !== null)
  @IsDateString({ strict: true })
  plannedDate?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((o: UpdateActivityDto) => o.replannedDate !== null)
  @IsDateString({ strict: true })
  replannedDate?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((o: UpdateActivityDto) => o.actualDate !== null)
  @IsDateString({ strict: true })
  actualDate?: string | null;

  @IsOptional()
  @ValidateIf((o: UpdateActivityDto) => o.partnerId !== null)
  @IsUUID()
  partnerId?: string | null;
}

/** Board selection: set (or clear, with null) the executor of many tasks of one project. */
export class AssignActivitiesDto {
  @IsUUID()
  projectId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione ao menos uma tarefa.' })
  @ArrayMaxSize(BOARD_SELECTION_MAX, {
    message: `Selecione no máximo ${BOARD_SELECTION_MAX} tarefas.`,
  })
  @IsUUID('all', { each: true })
  activityIds: string[];

  @ValidateIf((o: AssignActivitiesDto) => o.partnerId !== null)
  @IsUUID()
  partnerId: string | null;
}

/** Board selection: delete (logically) tasks of one project. */
export class DeleteActivitiesDto {
  @IsUUID()
  projectId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione ao menos uma tarefa.' })
  @ArrayMaxSize(BOARD_SELECTION_MAX, {
    message: `Selecione no máximo ${BOARD_SELECTION_MAX} tarefas.`,
  })
  @IsUUID('all', { each: true })
  activityIds: string[];
}

/** Admin moves a card on the board: a later column in the executor's place, or in and out of On hold. */
export class MoveActivityDto {
  @IsEnum(ActivityState)
  to: ActivityState;

  /** State the admin saw; a different current state means someone acted meanwhile (409). */
  @IsEnum(ActivityState)
  expectedState: ActivityState;

  /** To Aprovado pelo cliente: executor of the next step of the site, when it has none yet. */
  @IsOptional()
  @IsUUID()
  nextPartnerId?: string | null;
}

/** Cards returned at once by the board (filters narrow bigger projects). */
export const BOARD_LIMIT = 3000;

export const FLOW_STATUSES = ['ACTIVE', 'PRE_COMPLETED', 'NOT_APPLICABLE'] as const;

/** Site flow of one step: in the flow, already completed before Rollup, or not applicable. */
export class FlowDto {
  @IsIn(FLOW_STATUSES, { message: 'Situação da etapa inválida.' })
  status: (typeof FLOW_STATUSES)[number];
}
