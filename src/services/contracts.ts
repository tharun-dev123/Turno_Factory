import type { CellRecord, CreateCellInput, UpdateCellInput } from '@/models/cell';

/**
 * Data-source contracts. `cellService` and `authService` depend only on these interfaces.
 * Phase 1 implements them with local mock storage; the live implementation will target the Python backend.
 */

export interface CellRepository {
  /** All cells (unsorted). */
  list(): Promise<CellRecord[]>;
  getById(id: string): Promise<CellRecord | null>;
  findByBarcode(barcode: string): Promise<CellRecord | null>;
  /**
   * Create a cell. Must atomically reject a duplicate barcode (throw DuplicateBarcodeError) and assign
   * the serial number and timestamps.
   */
  create(input: CreateCellInput): Promise<CellRecord>;
  /**
   * Update a cell. Must reject a barcode that belongs to another cell (DuplicateBarcodeError) and a stale
   * `expectedVersion` (ConflictError).
   */
  update(id: string, input: UpdateCellInput): Promise<CellRecord>;
  /** Delete a cell. `requestId` makes a retried delete idempotent. */
  remove(id: string, requestId?: string): Promise<void>;
}

/** `admin` can read and write. `viewer` is read-only. Anything unknown is treated as `viewer`. */
export type UserRole = 'admin' | 'viewer';

export interface AuthTokenResult {
  token: string;
  /** ISO timestamp */
  expiresAt: string;
  username: string;
  /** Missing on a backend that predates roles; the app then treats the account as a viewer. */
  role?: UserRole | string;
  /** Bearer token for the backend's write API (live only). Missing when the account may not save changes. */
  apiToken?: string;
}

export interface AuthBackend {
  /** Validate shared factory credentials. Throws AuthError when invalid. */
  login(username: string, password: string): Promise<AuthTokenResult>;
  /** Tell the backend the user signed out (best effort; never throws). Optional: the mock has nothing to do. */
  logout?(): Promise<void>;
}
