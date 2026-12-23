import type { CellRecord } from '@/models/cell';

import type { CellRepository } from '../contracts';
import { ForbiddenError } from '../errors';
import { apiGet } from './apiClient';
import { mapSupplierRow, type SupplierRow } from './supplierMapper';

/**
 * Live, READ-ONLY cell source: `GET /api/suppliers` (the Incoming Cells of every make, with pallet and test values).
 * The backend has no write API for incoming cells yet, so create, update and delete are refused here.
 *
 * `list()` loads every make and every page (100 rows each). The last result is kept for a few minutes so that
 * opening a cell or looking up a scanned barcode does not reload everything; a lookup that misses reloads once.
 */

const PAGE_SIZE = 100;
const CACHE_MS = 5 * 60 * 1000;

interface SuppliersResponse {
  make?: unknown;
  rows?: unknown;
  pages?: unknown;
  makes?: unknown;
}

const READ_ONLY = 'Cell data is read-only for now: the backend does not accept changes from the app yet.';
const refuse = async (): Promise<never> => {
  throw new ForbiddenError(READ_ONLY);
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

export const liveCellRepository: CellRepository = {
  list: () => load(),
  async getById(id) {
    const find = (cells: CellRecord[]) => cells.find((cell) => cell.id === id) ?? null;
    return find(await known()) ?? find(await load());
  },
  async findByBarcode(barcode) {
    const needle = barcode.trim().toUpperCase();
    const find = (cells: CellRecord[]) => cells.find((cell) => cell.batteryBarcode.toUpperCase() === needle) ?? null;
    return find(await known()) ?? find(await load());
  },
  create: refuse,
  update: refuse,
  remove: refuse,
};
