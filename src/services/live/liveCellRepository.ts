import type { CellRecord } from '@/models/cell';

import type { CellRepository } from '../contracts';
import { AuthError, ForbiddenError, isTransientError, NotFoundError, TimeoutError } from '../errors';
import { newRequestId } from '../requestId';
import { apiGet, appGet, appPost } from './apiClient';
import { applyArrival, toArrivalBody, type ArrivalSaved } from './arrivalMapper';
import { mapSupplierRow, type SupplierRow } from './supplierMapper';

/**
 * Live cell source.
 *
 * Reads: `GET /api/suppliers` (the Incoming Cells of every make, with pallet and test values). `list()` loads every
 * make and every page (100 rows each). The last result is kept for a few minutes so that opening a cell or looking
 * up a scanned barcode does not reload everything. A barcode lookup that misses asks the backend about that one
 * serial (`GET /api/app/v1/arrival?serial=`): 404 means it is not in CellOS; otherwise the list reloads once.
 *
 * Writes: `update()` saves a cell's arrival values with `POST /api/app/v1/arrival` (see arrivalMapper). The backend
 * has no API to create or delete incoming cells (they come from the owner's supplier file upload), so those are
 * refused here.
 */

const PAGE_SIZE = 100;
const CACHE_MS = 5 * 60 * 1000;

interface SuppliersResponse {
  make?: unknown;
  rows?: unknown;
  pages?: unknown;
  makes?: unknown;
}

const NO_CREATE_DELETE = 'Cells are added and removed in CellOS (supplier file upload), not from the app.';
const refuse = async (): Promise<never> => {
  throw new ForbiddenError(NO_CREATE_DELETE);
};

let cached: { cells: CellRecord[]; at: number } | null = null;
let inflight: Promise<CellRecord[]> | null = null;

/** Forget the loaded cells (sign-in, sign-out). */
export function resetLiveCellCache(): void {
  cached = null;
}

function rowsOf(page: SuppliersResponse, make: string, into: Map<string, CellRecord>): void {
  if (!Array.isArray(page.rows)) return;
  for (const row of page.rows as SupplierRow[]) {
    const cell = mapSupplierRow(row, make);
    if (cell) into.set(cell.id, cell);
  }
}

const query = (make: string | undefined, page: number) => ({ make, page, page_size: PAGE_SIZE });

async function fetchAll(): Promise<CellRecord[]> {
  // The first call (no make) names every make and returns the first make's first page.
  const first = await apiGet<SuppliersResponse>('/api/suppliers', query(undefined, 1));
  const makes = Array.isArray(first.makes)
    ? (first.makes as { make?: unknown }[]).map((item) => item.make).filter((m): m is string => typeof m === 'string' && m !== '')
    : [];
  const cells = new Map<string, CellRecord>();
  for (const make of makes) {
    let page = make === first.make ? first : await apiGet<SuppliersResponse>('/api/suppliers', query(make, 1));
    rowsOf(page, make, cells);
    const pages = typeof page.pages === 'number' ? page.pages : 1;
    for (let next = 2; next <= pages; next += 1) {
      page = await apiGet<SuppliersResponse>('/api/suppliers', query(make, next));
      rowsOf(page, make, cells);
    }
  }
  return [...cells.values()];
}

function load(): Promise<CellRecord[]> {
  inflight ??= fetchAll()
    .then((cells) => {
      cached = { cells, at: Date.now() };
      return cells;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

async function known(): Promise<CellRecord[]> {
  return cached && Date.now() - cached.at < CACHE_MS ? cached.cells : load();
}

/** Put the saved copy of a cell into the loaded list, so screens show it without reloading everything. */
function replaceCached(cell: CellRecord): void {
  if (!cached) return;
  cached = { ...cached, cells: cached.cells.map((c) => (c.id === cell.id ? cell : c)) };
}

export const liveCellRepository: CellRepository = {
  list: () => load(),
  async getById(id) {
    const find = (cells: CellRecord[]) => cells.find((cell) => cell.id === id) ?? null;
    return find(await known()) ?? find(await load());
  },
  async findByBarcode(barcode) {
    const needle = barcode.trim().toUpperCase();
    const find = (cells: CellRecord[]) => cells.find((cell) => cell.batteryBarcode.toUpperCase() === needle) ?? null;
    const hit = find(await known());
    if (hit) return hit;
    // Not in the loaded list: ask the backend about this one serial instead of reloading every cell (7+ pages).
    // 404 = not in CellOS. Anything else (found, no cell no, already tested, no app token) means the cell may
    // exist but was added after the list loaded, so reload the list once and look again.
    try {
      await appGet('/api/app/v1/arrival', { serial: needle });
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      if (error instanceof AuthError || error instanceof TimeoutError || isTransientError(error)) throw error;
    }
    return find(await load());
  },
  create: refuse,
  async update(id, input) {
    const current = await liveCellRepository.getById(id);
    if (!current) throw new NotFoundError();
    // The backend has no record versions: `request_id` (one per save, the same on a retry) keeps a save from
    // being applied twice, and it refuses a cell whose cell no or test state changed (409).
    const body = toArrivalBody(current, input, input.requestId ?? newRequestId());
    const saved = await appPost<ArrivalSaved>('/api/app/v1/arrival', body);
    const updated = applyArrival(current, body, saved);
    replaceCached(updated);
    return updated;
  },
  remove: refuse,
};
