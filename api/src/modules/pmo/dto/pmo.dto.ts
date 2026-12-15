import { applyDecorators } from '@nestjs/common';
import { IntersectionType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { PaginationDto } from '../../../common/dto/pagination.dto';
import {
  EXECUTIVE_PROJECT,
  type ExecutiveProject,
  NEXT_STEPS,
  PMO_NOTE_MAX_FILES,
  WORK_DECISIONS,
  type WorkDecision,
} from '../pmo.rules';
import { INTERNAL_STATUSES } from '../pmo-board';
import { OVERVIEW_GROUPS } from '../pmo-overview';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const trimOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const MONTH_OR_NONE = /^(\d{4}-(0[1-9]|1[0-2])|none)$/;

/** Trims; empty strings become undefined (the cell had nothing). */
const clean = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.replace(/\s+/g, ' ').trim();
  return t === '' ? undefined : t;
};

const PO = ['OK', 'NOK'];

/** One line of the BASE sheet, already reduced to the columns Rollup uses (in the browser). */
export class PmoRowDto {
  @Transform(clean)
  @IsString()
  @MaxLength(60)
  pmts: string;

  @IsOptional()
  @IsIn(['SN', 'AS'])
  kind?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(40)
  siteCode?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(2)
  uf?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(80)
  region?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(120)
  towerOwner?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @IsOptional()
  @Matches(MONTH)
  metaMonth?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(60)
  stage?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(20)
  light?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  daysInStage?: number;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(60)
  reference?: string;

  @IsOptional()
  @Transform(clean)
  @IsString()
  @MaxLength(120)
  projectVendor?: string;

  @IsOptional()
  @IsIn(PO)
  poEquipment?: string;

  @IsOptional()
  @IsIn(PO)
  poSurvey?: string;

  @IsOptional()
  @IsIn(PO)
  poProject?: string;

  @IsOptional()
  @IsIn(PO)
  poInstaller?: string;

  @IsOptional()
  @IsIn(PO)
  poIntegrator?: string;

  /** Validations of the sheet: WR (Pré-Solução) sent and approved, PPI validated. */
  @IsOptional() @IsBoolean() wrSent?: boolean;
  @IsOptional() @IsBoolean() wrApproved?: boolean;
  @IsOptional() @IsBoolean() ppiDone?: boolean;

  // Panel only (filters and esteira of the sheet's Painel).
  /** Listed in the sheet's SN or AS tab; left out when the workbook has neither. */
  @IsOptional() @IsBoolean() inPanel?: boolean;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(10) projectYear?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(40) ovbk?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) surveyVendor?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) installerVendor?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) rolloutStatus?: string;

  // Scope (what will be done on the site): free text of the sheet. Keys: SCOPE_GROUPS.
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) intervention?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) workType?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) pmtsType?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) category?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) modality?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(40) coverage?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(200) ranSharing?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(60) technology?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(200) frequencies?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(300) finalTechnologies?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(40) mimo?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(10) remoteRru?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(500) equipmentNotes?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) itemsToRemove?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(200) cityBandwidth?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) structure?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) cabinet?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) cabinetNew?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) cabinetFence?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(40) cabinetStep?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(40) cabinetSharing?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) cabinetOwner?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) cabinetMaker?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) infraSupplier?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) alarm?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) transport?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) transportStatus?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) engStatus?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(500) engPending?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) objective?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) macroObjective?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(80) program?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) subProgram?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(120) megaProject?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(300) synergy?: string;
  @IsOptional() @Transform(clean) @IsString() @MaxLength(500) siteNotes?: string;
}

export class PmoImportDto {
  @Transform(clean)
  @IsString()
  @MaxLength(200)
  fileName: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'A planilha não tem linhas.' })
  @ArrayMaxSize(5000, { message: 'A planilha passa de 5.000 linhas.' })
  @ValidateNested({ each: true })
  @Type(() => PmoRowDto)
  rows: PmoRowDto[];
}

export const PMO_STATUS = ['NEW', 'UPDATED', 'SYNCED'] as const;
export type PmoStatus = (typeof PMO_STATUS)[number];

const bool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' ? true : value === false || value === 'false' ? false : value;

/** "?uf=CE&uf=PE" or "?uf=CE": always a list. */
const asList = ({ value }: { value: unknown }) =>
  value === undefined || value === '' ? undefined : Array.isArray(value) ? value : [value];

/** A slicer of the sheet's Painel: one or more values; "none" picks the empty cells. */
function SlicerValues(maxLength: number) {
  return applyDecorators(
    IsOptional(),
    Transform(asList),
    IsArray(),
    ArrayMaxSize(300),
    IsString({ each: true }),
    MaxLength(Math.max(maxLength, 4), { each: true }),
  );
}

/**
 * What the sheet's Painel filters by: the kind (one block per kind) and its slicers, each with as
 * many values as the user clicked; plus the cut and whether the PMTS are still in the sheet.
 */
export class PmoSlicerQuery {
  @IsOptional()
  @IsIn(['SN', 'AS'])
  kind?: string;

  @SlicerValues(80)
  region?: string[];

  @SlicerValues(2)
  uf?: string[];

  @SlicerValues(10)
  projectYear?: string[];

  /** YYYY-MM or "none" (no goal in the sheet). */
  @IsOptional()
  @Transform(asList)
  @IsArray()
  @ArrayMaxSize(300)
  @Matches(MONTH_OR_NONE, { each: true })
  metaMonth?: string[];

  @SlicerValues(40)
  ovbk?: string[];

  @SlicerValues(120)
  surveyVendor?: string[];

  @SlicerValues(120)
  projectVendor?: string[];

  @SlicerValues(120)
  installerVendor?: string[];

  /** Default "panel": only what the sheet's Painel counts (its SN and AS tabs); "all": the whole BASE. */
  @IsOptional()
  @IsIn(['panel', 'all'])
  cut?: string;

  /** Default: only PMTS still in the sheet. */
  @IsOptional()
  @IsIn(['yes', 'no', 'all'])
  inSheet?: string;
}

/** Filters shared by the dashboard numbers and the list. */
export class PmoFilterQuery extends IntersectionType(PmoSlicerQuery, PaginationDto) {
  /** One term, or several separated by ";" (any of them). */
  @IsOptional()
  @IsString()
  @MaxLength(4000, { message: 'A busca aceita até 4.000 caracteres por vez.' })
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  stage?: string;

  @IsOptional()
  @IsIn(['OK', 'NOK', 'none'])
  poProject?: string;

  /** How we checked the executive project (EXECUTIVE_PROJECT), only among the PMTS waiting for our Pré-Solução. */
  @IsOptional()
  @IsIn(EXECUTIVE_PROJECT)
  executiveProject?: string;

  /** What is left for us, or "none" (cannot be told). */
  @IsOptional()
  @IsIn([...NEXT_STEPS, 'none'])
  nextStep?: string;

  /** "Fazer?" (ours): DO or SKIP. */
  @IsOptional()
  @IsIn(WORK_DECISIONS)
  work?: string;

  /** Status interno (on Rollup's board) of the WR, PPI and BOQ, or "none" (not on the board). */
  @IsOptional()
  @IsIn([...INTERNAL_STATUSES, 'none'])
  boardWr?: string;

  @IsOptional()
  @IsIn([...INTERNAL_STATUSES, 'none'])
  boardPpi?: string;

  @IsOptional()
  @IsIn([...INTERNAL_STATUSES, 'none'])
  boardBoq?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  pmtsType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  light?: string;

  /** Only what the latest import added or changed. */
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  recent?: boolean;

  /** Project to compare with (status NEW / UPDATED / SYNCED). */
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsIn(PMO_STATUS)
  status?: PmoStatus;

  @IsOptional()
  @IsIn(['pmts', 'meta', 'stage', 'days', 'changed'])
  sort?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  dir?: string;
}

export class PmoExecutiveProjectDto {
  @IsIn(EXECUTIVE_PROJECT)
  status: ExecutiveProject;
}

/** An entry of the "Fazer?" history: what was said, by whom and when, and its files (.eml…). */
export class PmoNoteDto {
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(4000, { message: 'Texto longo demais (máximo de 4000 caracteres).' })
  text?: string | null;

  /** Who said it (e.g. the client's contact); who registers it is recorded on its own. */
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  saidBy?: string | null;

  /** When it was said (YYYY-MM-DD): the format, and a day the calendar has (not 2026-02-31). */
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(DAY, { message: 'Data inválida.' })
  @IsDateString({ strict: true }, { message: 'Data inválida.' })
  saidOn?: string | null;

  /** Files uploaded with purpose PMO_NOTE and not tied to a note yet. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PMO_NOTE_MAX_FILES, { message: `Anexe até ${PMO_NOTE_MAX_FILES} arquivos.` })
  @IsUUID('4', { each: true })
  fileIds?: string[];
}

/** "Fazer?": SKIP needs the reason (text); DO may come with a note. */
export class PmoWorkDecisionDto extends PmoNoteDto {
  @IsIn(WORK_DECISIONS)
  decision: WorkDecision;
}

export class PmoPullDto {
  @IsUUID()
  projectId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione ao menos um PMTS.' })
  @ArrayMaxSize(5000)
  @IsUUID('4', { each: true })
  ids: string[];
}

/** How the overview groups the sheet's PMTS (default: "Mega projeto"). */
export class PmoOverviewQuery {
  @IsOptional()
  @IsIn(Object.keys(OVERVIEW_GROUPS))
  by?: string;
}
