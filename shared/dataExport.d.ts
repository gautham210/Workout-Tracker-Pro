export interface ExportSpec {
  name: string;
  table: string;
  key: string;
  select: string;
  order: string;
  fields: string[];
  owner: (row: Record<string, unknown>) => unknown;
}

export const EXPORT_LIMITS: { pageSize: number; maxRows: number; maxJsonChars: number };
export const EXPORT_SPECS: ReadonlyArray<ExportSpec>;
export function csvCell(value: unknown): string;
export function toCsv(fields: ReadonlyArray<string>, rows: ReadonlyArray<Record<string, unknown>>): string;
export function collectExport(
  client: unknown,
  userId: string,
  options?: { signal?: AbortSignal; onProgress?: (progress: { table: string; rows: number }) => void },
): Promise<{
  files: Record<string, string>;
  counts: Record<string, number>;
  truncated: boolean;
}>;
export function buildManifest(
  userId: string,
  counts: Record<string, number>,
  localCounts?: Record<string, number>,
  truncated?: boolean,
  exportedAt?: string,
): Record<string, unknown>;
