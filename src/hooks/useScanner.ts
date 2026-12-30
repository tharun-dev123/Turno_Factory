import { useCallback, useEffect, useRef, useState } from 'react';

import { appConfig } from '@/config/appConfig';
import type { CellRecord, ScanSource } from '@/models/cell';
import { lookupScan, validateBarcode } from '@/services/cellService';
import { getErrorMessage } from '@/services/errors';

import type { ScanFeedbackKind } from './useScanFeedback';

/** What the Scan screen shows after a code is processed (screen 08 states). `success` = the cell was found. */
export type ScanResultView =
  | { kind: 'success'; cell: CellRecord }
  | { kind: 'notFound'; barcode: string }
  | { kind: 'invalid'; message: string; rawPayload: string }
  | { kind: 'error'; message: string; rawPayload: string };

/**
 * Visible scanner state, used to colour the frame:
 * ready (waiting for a code) -> checking (code detected, waiting for the backend) -> one of the results.
 */
export type ScannerStatus = 'ready' | 'checking' | 'success' | 'notFound' | 'invalid' | 'error';

export interface UseScannerOptions {
  /** Vibration / sound hook */
  feedback?: (kind: ScanFeedbackKind) => void;
  /** Override for the auto-continue delay after a success (ms). Defaults to appConfig. 0 = wait for the operator */
  autoContinueMs?: number;
  /** Override for how long a "not found" / invalid / error card stays (ms). Defaults to appConfig. 0 = until dismissed */
  messageDismissMs?: number;
}

/**
 * Scan session logic: debounce, looking the code up through cellService, feedback, and pausing.
 *
 * While a code is being checked or a result is on screen the scanner is PAUSED: further camera reads are
 * ignored, so a successful result can never be overwritten by the same code being read again. After a success
 * the scanner continues on its own after `autoContinueMs`; invalid and error cards clear themselves
 * after `messageDismissMs` (or sooner when the operator presses the button). "Not found" stays until the button is pressed.
 */
export function useScanner(options: UseScannerOptions = {}) {
  const { feedback } = options;
  const autoContinueMs = options.autoContinueMs ?? appConfig.scanner.autoContinueMs;
  const messageDismissMs = options.messageDismissMs ?? appConfig.scanner.messageDismissMs;

  const [result, setResult] = useState<ScanResultView | null>(null);
  const [processing, setProcessing] = useState(false);
  const [checkingPayload, setCheckingPayload] = useState<string | null>(null);
  const busy = useRef(false);
  const showingResult = useRef(false);
  const last = useRef<{ payload: string; at: number } | null>(null);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAutoTimer = () => {
    if (autoTimer.current) {
      clearTimeout(autoTimer.current);
      autoTimer.current = null;
    }
  };

  const dismissResult = useCallback(() => {
    clearAutoTimer();
    showingResult.current = false;
    setResult(null);
    // Keep the debounce for the code that is still in front of the camera; it expires after the cooldown.
    if (last.current) last.current = { ...last.current, at: Date.now() };
  }, []);

  const show = useCallback(
    (next: ScanResultView) => {
      clearAutoTimer();
      showingResult.current = true;
      setResult(next);
      // "Not found" stays until the operator presses the button; the other cards clear themselves.
      const delay = next.kind === 'success' ? autoContinueMs : next.kind === 'notFound' ? 0 : messageDismissMs;
      if (delay > 0) {
        autoTimer.current = setTimeout(() => {
          autoTimer.current = null;
          showingResult.current = false;
          setResult(null);
          if (last.current) last.current = { ...last.current, at: Date.now() };
        }, delay);
      }
    },
    [autoContinueMs, messageDismissMs],
  );

  useEffect(() => clearAutoTimer, []);

  const handleCode = useCallback(
    async (rawPayload: string, source: ScanSource = 'scan') => {
      if (busy.current) return;
      // Paused while a result is on screen: ignore the camera (manual entry is an explicit action).
      if (source === 'scan' && showingResult.current) return;

      // Debounce: ignore the same physical code while it is still in front of the camera.
      const now = Date.now();
      if (source === 'scan' && last.current?.payload === rawPayload && now - last.current.at < appConfig.scanner.cooldownMs) {
        return;
      }
      last.current = { payload: rawPayload, at: now };

      busy.current = true;
      setProcessing(true);
      setCheckingPayload(rawPayload);
      if (source === 'scan') feedback?.('detected');
      try {
        const check = validateBarcode(rawPayload);
        if (!check.ok) {
          feedback?.('error');
          show({ kind: 'invalid', message: check.message, rawPayload });
          return;
        }

        const outcome = await lookupScan(rawPayload);
        switch (outcome.status) {
          case 'found':
            feedback?.('success');
            show({ kind: 'success', cell: outcome.cell });
            break;
          case 'not_found':
            feedback?.('warning');
            show({ kind: 'notFound', barcode: outcome.barcode });
            break;
          case 'invalid':
            feedback?.('error');
            show({ kind: 'invalid', message: outcome.message, rawPayload });
            break;
        }
      } catch (error) {
        feedback?.('error');
        // Allow the operator to rescan this code right away.
        last.current = null;
        show({ kind: 'error', message: getErrorMessage(error), rawPayload });
      } finally {
        busy.current = false;
        setProcessing(false);
        setCheckingPayload(null);
      }
    },
    [feedback, show],
  );

  const status: ScannerStatus = processing ? 'checking' : result ? result.kind : 'ready';
  /** True while the camera should not deliver codes (checking, or a result on screen). */
  const paused = processing || result !== null;

  return {
    result,
    status,
    paused,
    processing,
    checkingPayload,
    autoContinueMs,
    handleCode,
    dismissResult,
  };
}
