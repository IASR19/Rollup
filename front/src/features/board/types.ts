import type { ActivityState } from '@/features/projects/types';

/** Profiles a column's rules name (same keys as the API, board.rules.ts). ADMIN includes superadmins. */
export type BoardRole = 'SUPERADMIN' | 'ADMIN' | 'PMO' | 'PARTNER';

export const BOARD_ROLE_LABEL: Record<BoardRole, string> = {
  SUPERADMIN: 'Superadmins',
  ADMIN: 'Todos os admins',
  PMO: 'PMO',
  PARTNER: 'Executores (nas tarefas deles)',
};

export interface Audience {
  roles: BoardRole[];
  userIds: string[];
}

export type ColumnRequirement = 'EXECUTOR' | 'SUBMISSION' | 'DUE_DATE';

export const REQUIREMENT_LABEL: Record<ColumnRequirement, string> = {
  EXECUTOR: 'Ter um executor',
  SUBMISSION: 'Ter o arquivo da revisão atual',
  DUE_DATE: 'Ter um prazo',
};

export type FieldType = 'TEXT' | 'DATE' | 'CHOICE' | 'CHECK';

export const FIELD_TYPE_LABEL: Record<FieldType, string> = { TEXT: 'Texto', DATE: 'Data', CHOICE: 'Lista de opções', CHECK: 'Confirmação (marcar)' };

/** Something to fill in when a card enters the column. */
export interface ColumnField {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
}

/** What was filled in, by field id. */
export type ColumnValues = Record<string, string | boolean>;

/** A column as the signed-in user sees it. */
export interface BoardColumnView {
  /** The state of a system column, or the id of a created one. */
  key: string;
  custom: boolean;
  title: string;
  /** The step of the flow its cards are in. */
  baseState: ActivityState;
  canPut: boolean;
  canTake: boolean;
  requires: ColumnRequirement[];
  fields: ColumnField[];
}

export interface BoardView {
  columns: BoardColumnView[];
  canConfigure: boolean;
}

/** What the configuration form edits. */
export interface ColumnDraft {
  title: string;
  baseState: ActivityState;
  put: Audience;
  view: Audience;
  take: Audience;
  requires: ColumnRequirement[];
  fields: ColumnField[];
}

export interface ColumnConfig extends ColumnDraft {
  id: string;
  /** Cards in it now. */
  cards: number;
}

export interface BoardConfig {
  order: string[];
  columns: ColumnConfig[];
}
