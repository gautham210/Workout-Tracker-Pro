export interface ParsedCsv {
  headers: string[];
  rows: string[][];
}

export interface ImportedSet {
  set_number: number;
  weight_kg: number;
  reps: number;
  completed: boolean;
  rpe: number | null;
  rir: number | null;
  is_warmup: boolean;
  notes: string;
}

export interface ImportedExercise {
  name: string;
  sets: ImportedSet[];
}

export interface ImportedWorkout {
  key: string;
  sourceId: string | null;
  name: string;
  date: string;
  notes: string;
  minutes: number | null;
  exercises: ImportedExercise[];
  invalid: boolean;
  rows: number[];
}

export interface ParsedWorkoutCsvResult {
  version: 1;
  source: 'Hevy' | 'Strong 6.2' | 'Strong legacy';
  unit: 'kg' | 'lb';
  headers: string[];
  workouts: ImportedWorkout[];
  errors: Array<{ row: number; message: string }>;
  blockedWorkouts: number;
  warnings: string[];
  sourceRows: number;
}

export const IMPORT_LIMITS: { bytes: number; rows: number; cell: number; workouts: number };
export function readCsv(text: string, delimiter?: string): ParsedCsv;
export function importDate(value: string, offset: number): string;
export function parseWorkoutCsv(
  text: string,
  options?: { offsetMinutes?: number; strongUnit?: 'kg' | 'lb'; unknownSetType?: 'working' | 'warmup' },
): ParsedWorkoutCsvResult;
export function mapImportGraphs(
  parsed: ParsedWorkoutCsvResult,
  mappings: Record<string, string>,
  catalog: Array<{ id: string; name?: string }>,
  userId: string,
): Promise<Array<Record<string, unknown>>>;
