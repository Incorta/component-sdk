/**
 * Write-back (INC-106071): a component saves changed rows. Incorta's backend starts a Cairo run
 * that may wait for an approval, writes every row or none, then reloads the Incorta schema.
 * Needs a host that supports write-back; older hosts don't answer, and the save ends in
 * `start_unknown` with the code `host_error`.
 */

export type WritebackKey = Record<string, unknown>;

/** A row's version, as the query returned it: a non-negative integer, or a decimal string. */
export type WritebackVersion = number | string;

export type WritebackChange =
  | { op: 'insert'; key: WritebackKey; values: Record<string, unknown> }
  | { op: 'update'; key: WritebackKey; values: Record<string, unknown>; version: WritebackVersion }
  | { op: 'delete'; key: WritebackKey; version: WritebackVersion };

export interface WritebackBatch {
  /**
   * Unique per save, at most 200 characters. Sending the same batch again with the same
   * `batchId` starts the run at most once, so keep it when retrying.
   */
  batchId: string;
  /** 1 to 500 changes. */
  changes: WritebackChange[];
}

export type WritebackRunState =
  | 'pending_approval'
  | 'writing'
  | 'loading'
  | 'succeeded'
  | 'conflict'
  | 'rejected'
  | 'failed';

export interface WritebackRowOutcome {
  key: WritebackKey;
  outcome: 'applied' | 'conflict' | 'not_applied';
  /** For a conflict: the row was changed by someone else, is gone, or already exists. */
  reason?: 'changed' | 'gone' | 'exists';
  /** The row's new version, when applied. */
  version?: WritebackVersion;
  message?: string;
}

export interface WritebackRunStatus {
  state: WritebackRunState;
  rows?: WritebackRowOutcome[];
  message?: string;
}

export type WritebackErrorCode =
  | 'invalid_request'
  | 'writeback_unavailable'
  | 'forbidden'
  | 'conflict'
  | 'server_error'
  | 'network_error'
  | 'host_error'
  | 'save_in_progress'
  | 'nothing_to_retry'
  | 'nothing_to_resume'
  | 'nothing_to_reset';

/** `name` is 'WritebackFailed'. */
export interface WritebackFailed extends Error {
  code: WritebackErrorCode | string;
  httpStatus?: number;
}

/**
 * Where a save stands. `start_unknown`: the start may or may not have reached the backend (no
 * answer, a network error or a 5xx). `run_unknown`: the run started but its status can no longer
 * be read. In both, the run may still write, so a new save is refused until the outcome is known.
 */
export type WritebackPhase = 'idle' | 'starting' | 'following' | 'start_unknown' | 'run_unknown';

export interface UseWritebackResult {
  /** Starts a save. Rejects if it doesn't start; the run's outcome is in `status`. */
  save(batch: WritebackBatch): Promise<{ runId: string }>;
  /** After `start_unknown`: sends the same batch again, with the same `batchId`. */
  retry(): Promise<{ runId: string }>;
  /** After `run_unknown`: starts reading the run's status again. */
  resume(): void;
  /**
   * After `start_unknown` or `run_unknown`: gives up on the save and allows a new one. Only for
   * when the person accepts that the earlier save may still be written.
   */
  reset(): void;
  runId?: string;
  status?: WritebackRunStatus;
  error?: WritebackFailed;
  phase: WritebackPhase;
  /** True from `save` until the run has ended, the start was refused, or `reset` is called. */
  isSaving: boolean;
}
