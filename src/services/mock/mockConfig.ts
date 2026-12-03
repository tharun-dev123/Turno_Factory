/**
 * TEMPORARY mock-mode settings. Deleted in Phase 2.
 *
 * EXPO_PUBLIC_MOCK_SEED=empty  -> start with no cells (to see empty states)
 * EXPO_PUBLIC_MOCK_SEED=full   -> start with 460 dummy cells in 6 batches (two full, four partly filled) (default)
 * EXPO_PUBLIC_MOCK_SEED=basic  -> start with the first 20 dummy cells in 2 batches (used by the tests)
 *
 * The seed is applied only the first time (when nothing is stored yet). To re-seed, clear the app data.
 */
export type MockSeedMode = 'full' | 'basic' | 'empty';

const seedEnv = process.env.EXPO_PUBLIC_MOCK_SEED;
export const mockSeedMode: MockSeedMode = seedEnv === 'empty' || seedEnv === 'basic' ? seedEnv : 'full';

/** Simulated network latency range in ms, so loading states are visible during development. */
export const MOCK_LATENCY_MS = { min: 120, max: 320 } as const;

export function mockDelay(): Promise<void> {
  const ms = MOCK_LATENCY_MS.min + Math.random() * (MOCK_LATENCY_MS.max - MOCK_LATENCY_MS.min);
  return new Promise((resolve) => setTimeout(resolve, ms));
}
