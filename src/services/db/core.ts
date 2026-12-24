import { isSupabaseConfigured, supabase } from '../supabase';
import { isDemoSandboxActive } from '../demoSandbox';

/** Common shape of PostgREST and Storage errors. */
export interface ErrorLike {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}

/**
 * Error thrown by the data layer. Wraps Supabase/PostgREST errors so the UI
 * can display a useful message and optional diagnostic code.
 */
export class DbError extends Error {
  readonly code?: string;
  readonly details?: string;
  readonly hint?: string;

  constructor(message: string, error?: ErrorLike | null) {
    super(error?.message ? `${message}: ${error.message}` : message);
    this.name = 'DbError';
    this.code = error?.code;
    this.details = error?.details;
    this.hint = error?.hint;
  }
}

/**
 * Returns the configured Supabase client or throws a clear error.
 * Demo mode must branch before calling the data layer.
 */
export function db() {
  if (isDemoSandboxActive()) {
    throw new DbError('The live demo is read-only. Create an account to edit a real family.');
  }
  if (!isSupabaseConfigured || !supabase) {
    throw new DbError(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.',
    );
  }
  return supabase;
}

type ThenableResult<T> = PromiseLike<{
  data: T;
  error: ErrorLike | null;
}>;

/** Awaits a query that returns a single object (or null). */
export async function queryOne<T>(
  promise: ThenableResult<T | null>,
  context: string,
): Promise<T> {
  const { data, error } = await promise;
  if (error) throw new DbError(context, error);
  if (data === null || data === undefined) {
    throw new DbError(`${context}: record not found`);
  }
  return data;
}

/** Awaits a query that returns an array. */
export async function queryMany<T>(
  promise: ThenableResult<T[] | null>,
  context: string,
): Promise<T[]> {
  const { data, error } = await promise;
  if (error) throw new DbError(context, error);
  return data ?? [];
}

export const PAGE_SIZE = 1000;

/**
 * Loads every row of a list. The API returns at most 1,000 rows per request
 * and drops the rest without an error, so larger lists are read in pages.
 * `page` must request an exact count and use a stable order (end with `id`).
 */
export async function queryAll<T extends { id: string }>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: ErrorLike | null; count: number | null }>,
  context: string,
): Promise<T[]> {
  // Keyed by id: a row can appear on two pages if someone edits meanwhile.
  const rows = new Map<string, T>();
  let offset = 0;
  for (;;) {
    const { data, error, count } = await page(offset, offset + PAGE_SIZE - 1);
    if (error) throw new DbError(context, error);
    const batch = data ?? [];
    for (const row of batch) rows.set(row.id, row);
    offset += batch.length;
    if (batch.length === 0 || offset >= (count ?? 0)) return [...rows.values()];
  }
}

/** Deletes rows and reports whether any row was really removed. */
export async function deleteReturning(
  promise: ThenableResult<{ id: string }[] | null>,
  context: string,
): Promise<boolean> {
  return (await queryMany(promise, context)).length > 0;
}

/**
 * True when the row no longer exists. After a delete that removed nothing, this
 * tells a second click that lost the race from a delete the database blocked.
 */
export async function isGone(table: string, id: string): Promise<boolean> {
  const rows = await queryMany<{ id: string }>(
    db().from(table).select('id').eq('id', id),
    'check deletion',
  );
  return rows.length === 0;
}

/** Awaits a query where only success/failure matters (insert/delete). */
export async function execute(
  promise: ThenableResult<unknown>,
  context: string,
): Promise<void> {
  const { error } = await promise;
  if (error) throw new DbError(context, error);
}

/** Removes keys whose value is `undefined` so partial updates stay partial. */
export function defined<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}
