import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { BatchSummary } from '@/models/batch';
import type { Manufacturer } from '@/models/cell';
import { filterBatches, getBatchesOverview, type BatchStats } from '@/services/cellService';
import { getErrorMessage } from '@/services/errors';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Batch list + totals + search/filter for the All Batches screen. Talks only to cellService. Reloads on focus and on
 * pull-to-refresh. Searching and filtering narrow the loaded list on the phone, so they never cause a request, and
 * the totals always count every batch and cell.
 */
export function useBatches() {
  const [query, setQuery] = useState('');
  const [manufacturer, setManufacturer] = useState<Manufacturer | null>(null);
  const [allBatches, setAllBatches] = useState<BatchSummary[]>([]);
  const [stats, setStats] = useState<BatchStats | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const requestId = useRef(0);
  // Later reloads are silent so the list never blanks out.
  const hasLoaded = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    const id = ++requestId.current;
    if (mode === 'initial') setState('loading');
    if (mode === 'refresh') setRefreshing(true);
    try {
      const overview = await getBatchesOverview();
      if (id !== requestId.current) return; // a newer request superseded this one
      hasLoaded.current = true;
      setAllBatches(overview.batches);
      setStats(overview.stats);
      setError(null);
      setState('ready');
    } catch (e) {
      if (id !== requestId.current) return;
      setError(getErrorMessage(e));
      if (mode !== 'silent') setState('error');
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(hasLoaded.current ? 'silent' : 'initial');
    }, [load]),
  );

  const batches = useMemo(() => filterBatches(allBatches, query, manufacturer), [allBatches, query, manufacturer]);
  const filtersActive = manufacturer !== null;
  const clearAll = useCallback(() => {
    setQuery('');
    setManufacturer(null);
  }, []);

  const refresh = useCallback(() => load('refresh'), [load]);
  const retry = useCallback(() => load('initial'), [load]);

  return { query, setQuery, manufacturer, setManufacturer, filtersActive, clearAll, batches, stats, state, error, refreshing, refresh, retry };
}
