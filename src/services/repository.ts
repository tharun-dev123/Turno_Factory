import type { AuthBackend, CellRepository } from './contracts';
import { liveAuthBackend } from './live/liveAuthBackend';
import { liveCellRepository } from './live/liveCellRepository';

/**
 * SINGLE SELECTION POINT for the data source: the Python backend (`./live`).
 * No screen or component imports this file; only `cellService` and `authService` do.
 */
export const cellRepository: CellRepository = liveCellRepository;
export const authBackend: AuthBackend = liveAuthBackend;
