export const APP_TIMEZONE = 'America/Sao_Paulo';

/**
 * Converts a local São Paulo date (YYYY-MM-DD) to the UTC instant of its start.
 * São Paulo has no DST since 2019 (UTC-03:00).
 */
export function startOfLocalDay(date: string): Date {
  return new Date(`${date}T00:00:00-03:00`);
}

export function endOfLocalDayExclusive(date: string): Date {
  const start = startOfLocalDay(date);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000);
}

export function periodRange(from?: string, to?: string): { start?: Date; end?: Date } {
  return {
    start: from ? startOfLocalDay(from) : undefined,
    end: to ? endOfLocalDayExclusive(to) : undefined,
  };
}

export function formatLocalDateTime(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: APP_TIMEZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}
