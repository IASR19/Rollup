import type { ActivityCard, ActivityList } from '@/features/activities/types';
import { type CellValue, normalizeHeader } from '@/features/projects/sheet';
import type { LoadedSheet } from '@/features/projects/workbook';
import { api } from '@/shared/api/client';

/** Headers of the board's spreadsheet that the import reads back. */
export const ID_HEADER = 'ID da tarefa (não altere)';
export const PLAN_HEADER = 'Data plan';

/** The new planned date of one task, as the API takes it. */
export interface PlannedDate {
  activityId: string;
  plannedDate: string;
}

/** Same limit as the API (BOARD_SELECTION_MAX). */
const MAX_DATES = 3000;

/**
 * Every card of the query. The board stops at its limit: a bigger project is read one document of
 * the pipeline at a time.
 */
export async function loadAllCards(query: Record<string, string>, stepIds: string[]): Promise<ActivityList> {
  const all = await api.get<ActivityList>('/activities', query);
  if (!all.truncated || query.projectDeliverableId || !stepIds.length) return all;
  const items: ActivityCard[] = [];
  let truncated = false;
  for (const projectDeliverableId of stepIds) {
    const part = await api.get<ActivityList>('/activities', { ...query, projectDeliverableId });
    items.push(...part.items);
    truncated ||= part.truncated;
  }
  return { ...all, items, truncated };
}

export async function savePlannedDates(projectId: string, dates: PlannedDate[]) {
  let updated = 0;
  for (let i = 0; i < dates.length; i += MAX_DATES) {
    const res = await api.post<{ updated: number }>('/activities/dates', { projectId, dates: dates.slice(i, i + MAX_DATES) });
    updated += res.updated;
  }
  return updated;
}

const DAY_MS = 86_400_000;

/** Date cell, "DD/MM/AAAA", "AAAA-MM-DD" or Excel's day number → YYYY-MM-DD; null when it is not a date. */
export function parseDay(value: CellValue): string | null {
  // A date cell someone formatted as a number: days since 30/12/1899.
  if (typeof value === 'number') return value > 20_000 && value < 80_000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * DAY_MS).toISOString().slice(0, 10) : null;
  const text = String(value ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(text);
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(text);
  if (!iso && !br) return null;
  const [y, m, d] = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : [Number(br![3]) + (br![3].length === 2 ? 2000 : 0), Number(br![2]), Number(br![1])];
  const date = new Date(Date.UTC(y, m - 1, d));
  // 31/02 rolls over to March: not a date.
  return y >= 2000 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

export interface DateChange {
  card: ActivityCard;
  to: string;
}

export interface DatesPreview {
  changes: DateChange[];
  errors: { line: number; message: string }[];
  /** Rows with the date the task already has, or with no date (an empty cell keeps the current one). */
  unchanged: number;
}

/** What the spreadsheet changes, against the tasks as they are now. Throws when it is not the board's. */
export function readDates(sheets: LoadedSheet[], cards: ActivityCard[]): DatesPreview {
  const idHeader = normalizeHeader(ID_HEADER);
  const planHeaders = [normalizeHeader(PLAN_HEADER), 'data planejada'];
  for (const { matrix } of sheets) {
    const top = matrix.findIndex((r) => r.some((c) => normalizeHeader(c) === idHeader));
    if (top < 0) continue;
    const headers = matrix[top].map(normalizeHeader);
    const idCol = headers.indexOf(idHeader);
    const dateCol = headers.findIndex((h) => planHeaders.includes(h));
    if (dateCol < 0) continue;

    const byId = new Map(cards.map((c) => [c.id, c]));
    const seen = new Set<string>();
    const preview: DatesPreview = { changes: [], errors: [], unchanged: 0 };
    matrix.slice(top + 1).forEach((row, i) => {
      const line = top + i + 2;
      const id = String(row[idCol] ?? '').trim();
      const value = row[dateCol] ?? null;
      const empty = value === null || String(value).trim() === '';
      if (!id) {
        if (!empty) preview.errors.push({ line, message: 'Linha sem o ID da tarefa.' });
        return;
      }
      const card = byId.get(id);
      if (!card) {
        preview.errors.push({ line, message: 'Esta tarefa não existe mais neste projeto.' });
        return;
      }
      const name = `${card.site.siteCode} · ${card.deliverable.name}`;
      if (seen.has(id)) {
        preview.errors.push({ line, message: `${name}: tarefa repetida na planilha (vale a primeira linha).` });
        return;
      }
      seen.add(id);
      if (empty) {
        preview.unchanged++;
        return;
      }
      const to = parseDay(value);
      if (!to) preview.errors.push({ line, message: `${name}: "${value}" não é uma data. Use DD/MM/AAAA.` });
      else if (to === card.plannedDate) preview.unchanged++;
      else preview.changes.push({ card, to });
    });
    return preview;
  }
  throw new Error(`A planilha precisa ter as colunas "${ID_HEADER}" e "${PLAN_HEADER}". Use a que sai do botão Exportar Excel do quadro.`);
}
