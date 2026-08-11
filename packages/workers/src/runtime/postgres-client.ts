/**
 * Narrow structural view of the Supabase/PostgREST client used by workers.
 * Keeping this boundary local avoids coupling worker business logic to a
 * concrete database SDK while still validating the runtime adapter shape.
 */
export interface DatabaseError {
  code?: string;
  message: string;
}

export interface DatabaseResult {
  data: unknown;
  error: DatabaseError | null;
  count?: number | null;
}

export interface DatabaseQuery extends PromiseLike<DatabaseResult> {
  select(columns?: string): DatabaseQuery;
  insert(values: unknown): DatabaseQuery;
  upsert(values: unknown, options?: Readonly<Record<string, unknown>>): DatabaseQuery;
  update(values: unknown): DatabaseQuery;
  delete(): DatabaseQuery;
  eq(column: string, value: unknown): DatabaseQuery;
  in(column: string, values: readonly unknown[]): DatabaseQuery;
  is(column: string, value: null): DatabaseQuery;
  not(column: string, operator: string, value: unknown): DatabaseQuery;
  lte(column: string, value: unknown): DatabaseQuery;
  lt(column: string, value: unknown): DatabaseQuery;
  order(column: string, options?: { ascending?: boolean }): DatabaseQuery;
  limit(count: number): DatabaseQuery;
  maybeSingle(): PromiseLike<DatabaseResult>;
  single(): PromiseLike<DatabaseResult>;
}

export interface DatabaseClient {
  from(table: string): DatabaseQuery;
  rpc(name: string, args?: Readonly<Record<string, unknown>>): DatabaseQuery;
}

export function asDatabaseClient(value: unknown): DatabaseClient {
  if (!isRecord(value) || typeof value.from !== "function" || typeof value.rpc !== "function") {
    throw new Error("worker database client must expose from() and rpc()");
  }
  return value as unknown as DatabaseClient;
}

export function requireDatabaseData(result: DatabaseResult, operation: string): unknown {
  if (result.error) throw new Error(`${operation} failed: ${result.error.message}`);
  return result.data;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
