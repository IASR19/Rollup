import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { IssueOwner } from '../../issues/entities/issue.entity';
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
  @MaxLength(4000, { message: 'A busca aceita até 4.000 caracteres por vez.' })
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

/** Client approval: who does one of the next steps of the site that has no executor yet. */
export class NextPartnerDto {
  @IsUUID()
  activityId: string;

  @IsUUID()
  partnerId: string;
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

  /** Delivery: what the executor wants to tell about it (shown in the task's comments). */
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  /** Internal review: one answer per active checklist item of the project for this document. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ChecklistAnswerDto)
  checklist?: ChecklistAnswerDto[];

  /**
   * Client approval: executor of each next step of the site that has none yet (PPI and BOQ in
   * parallel are both next steps of the Pré-Solução).
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => NextPartnerDto)
  nextPartners?: NextPartnerDto[];

  /** Older clients: executor of the first next step with none yet (`nextPartners` wins). */
  @IsOptional()
  @IsUUID()
  nextPartnerId?: string | null;
}

export class AddCommentDto {
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  text: string;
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

/** The new planned date ("data plan") of one task; a date is never cleared in bulk. */
export class PlannedDateDto {
  @IsUUID()
  activityId: string;

  @IsDateString({ strict: true }, { message: 'Data planejada inválida.' })
  @MaxLength(10, { message: 'Data planejada inválida.' })
  plannedDate: string;
}

/** Many planned dates of one project at once (spreadsheet of the board). */
export class PlanDatesDto {
  @IsUUID()
  projectId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Nenhuma data para alterar.' })
  @ArrayMaxSize(BOARD_SELECTION_MAX, {
    message: `Altere no máximo ${BOARD_SELECTION_MAX} datas por vez.`,
  })
  @ArrayUnique((d: PlannedDateDto) => d?.activityId, { message: 'Há tarefa repetida na lista.' })
  @ValidateNested({ each: true })
  @Type(() => PlannedDateDto)
  dates: PlannedDateDto[];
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

  /** New planned dates of selected tasks, saved before the executor is told (the notice has them). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(BOARD_SELECTION_MAX)
  @ArrayUnique((d: PlannedDateDto) => d?.activityId, { message: 'Há tarefa repetida na lista.' })
  @ValidateNested({ each: true })
  @Type(() => PlannedDateDto)
  dates?: PlannedDateDto[];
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

  /** To Aprovado pelo cliente: executor of each next step of the site that has none yet. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => NextPartnerDto)
  nextPartners?: NextPartnerDto[];

  /** Older clients: executor of the first next step with none yet (`nextPartners` wins). */
  @IsOptional()
  @IsUUID()
  nextPartnerId?: string | null;

  /** Created column of the step `to` to put it in, once there. */
  @IsOptional()
  @IsUUID()
  columnId?: string | null;

  /** What the column asks for, by field id (checked against the column in the service). */
  @IsOptional()
  @IsObject()
  values?: Record<string, unknown>;
}

/** Puts the card in a created column of its step, or takes it out (null). */
export class SetColumnDto {
  @ValidateIf((o: SetColumnDto) => o.columnId !== null)
  @IsUUID()
  columnId: string | null;

  @IsEnum(ActivityState)
  expectedState: ActivityState;

  @IsOptional()
  @IsObject()
  values?: Record<string, unknown>;
}

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Stops the task: what the problem is, when it was found and who it was reported to. */
export class OpenPendencyDto {
  @IsEnum(ActivityState)
  expectedState: ActivityState;

  @Transform(trimText)
  @IsString()
  @MinLength(3, { message: 'Diga qual é a pendência.' })
  @MaxLength(160)
  title: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsDateString({ strict: true }, { message: 'Informe quando a pendência foi levantada.' })
  @MaxLength(10)
  raisedOn: string;

  @Transform(trimText)
  @IsString()
  @MinLength(2, { message: 'Informe para quem a pendência foi reportada.' })
  @MaxLength(160)
  reportedTo: string;

  /** Who has to act to solve it. */
  @IsEnum(IssueOwner)
  owner: IssueOwner;
}

/** Puts the task back to work: who solved it, when and how. */
export class ResolvePendencyDto {
  @Transform(trimText)
  @IsString()
  @MinLength(2, { message: 'Informe quem resolveu.' })
  @MaxLength(160)
  solvedBy: string;

  @IsDateString({ strict: true }, { message: 'Informe quando foi resolvida.' })
  @MaxLength(10)
  solvedOn: string;

  @Transform(trimText)
  @IsString()
  @MinLength(3, { message: 'Diga como a pendência foi resolvida.' })
  @MaxLength(2000)
  resolution: string;
}

/** Cards returned at once by the board (filters narrow bigger projects). */
export const BOARD_LIMIT = 3000;

export const FLOW_STATUSES = ['ACTIVE', 'PRE_COMPLETED', 'NOT_APPLICABLE'] as const;

/** Site flow of one step: in the flow, already completed before Rollup, or not applicable. */
export class FlowDto {
  @IsIn(FLOW_STATUSES, { message: 'Situação da etapa inválida.' })
  status: (typeof FLOW_STATUSES)[number];
}
