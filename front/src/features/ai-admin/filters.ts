import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { pad2, todayLocal } from '@/lib/format';

import type { AiFilterValues } from './types';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** YYYY-MM → first and last day (YYYY-MM-DD). */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad2(last)}` };
}

/** The last `count` months up to the current one, newest first. */
export function recentMonths(count = 12): string[] {
  let [y, m] = todayLocal().slice(0, 7).split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(`${y}-${pad2(m)}`);
    if (--m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

/** Filters of the Efetividade/Rankings tabs, kept in the URL (`tipo`, `mes`, `empresa`, `executor`). */
export function useAiFilters() {
  const [params, setParams] = useSearchParams();
  const month = MONTH.test(params.get('mes') ?? '') ? (params.get('mes') as string) : todayLocal().slice(0, 7);
  const typeId = params.get('tipo') ?? '';
  const companyId = params.get('empresa') ?? '';
  const partnerId = params.get('executor') ?? '';

  const values = useMemo<AiFilterValues>(
    () => ({ typeId, companyId, partnerId, ...monthBounds(month) }),
    [typeId, companyId, partnerId, month],
  );

  const set = useCallback(
    (key: 'tipo' | 'mes' | 'empresa' | 'executor', value: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          next.delete('pag'); // a new filter goes back to the first page
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return { values, month, set };
}
