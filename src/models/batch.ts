/**
 * A batch groups cells. Batches are not stored separately: they are derived from the `batchId` on each cell,
 * so the list always matches the cells.
 */

import type { Manufacturer, VisualInspectionStatus } from './cell';

/** Cells per full batch. A new cell goes into the newest batch until it holds this many. */
export const BATCH_CAPACITY = 120;

/** Cells without a batch (for example records saved before batches existed) are shown together under this id. */
export const UNASSIGNED_BATCH_ID = 'unassigned';

export interface BatchSummary {
  id: string;
  /** Display name, e.g. "Batch 001" */
  name: string;
  cellCount: number;
  capacity: number;
  /** True for app batches (`batch-001`), which fill up to `capacity`. False for a pallet, which has no fixed size: `capacity` then equals `cellCount`. */
  tracksCapacity: boolean;
  /** ISO timestamp of the newest change to any cell in the batch */
  lastUpdatedAt: string;
  /** Manufacturers of the cells in this batch (cells without one are not listed) */
  manufacturers: Manufacturer[];
  /** Cells per visual inspection status (every status present, 0 when none) */
  statusCounts: Record<VisualInspectionStatus, number>;
}

/** `makeBatchId(3)` -> `batch-003` */
export function makeBatchId(sequence: number): string {
  return `batch-${String(sequence).padStart(3, '0')}`;
}

/** `batch-003` -> 3. Returns null for ids that do not follow the pattern. */
export function batchSequence(id: string): number | null {
  const match = /^batch-(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
}

export function formatBatchName(id: string): string {
  if (id === UNASSIGNED_BATCH_ID) return 'Unassigned';
  const sequence = batchSequence(id);
  return sequence === null ? id : `Batch ${String(sequence).padStart(3, '0')}`;
}
