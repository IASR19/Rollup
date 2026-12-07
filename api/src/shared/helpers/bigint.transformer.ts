import { ValueTransformer } from 'typeorm';

/** Maps Postgres bigint (returned as string by `pg`) to a JS number, failing loudly if unsafe. */
export const bigintTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => {
    if (value === null || value === undefined) return value;
    const n = Number(value);
    if (!Number.isSafeInteger(n)) throw new Error(`Unsafe bigint value: ${value}`);
    return n;
  },
};
