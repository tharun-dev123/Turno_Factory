import { appConfig } from '@/config/appConfig';
import type { ScannerStatus } from '@/hooks/useScanner';

const MAX_ID_IN_LABEL = 14;

function shortId(value: string): string {
  const v = value.trim();
  return v.length <= MAX_ID_IN_LABEL ? v : `${v.slice(0, MAX_ID_IN_LABEL)}…`;
}

/** Text for the pill under the scanner frame, per state. */
export function scannerLabel(status: ScannerStatus, checkingPayload: string | null): string {
  switch (status) {
    case 'ready':
      return appConfig.scanner.alignHint;
    case 'checking':
      return checkingPayload ? `CHECKING ${shortId(checkingPayload)}` : 'CHECKING…';
    case 'success':
      return 'CELL FOUND';
    case 'notFound':
      return 'CELL NOT FOUND';
    case 'invalid':
      return 'INVALID QR CODE';
    case 'error':
      return 'NOT CONFIRMED • SCAN AGAIN';
  }
}
