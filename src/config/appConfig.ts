import Constants from 'expo-constants';

import { resolveApiBaseUrl } from './runtimeConfig';

/**
 * Centralized application configuration.
 * Screens and components must read station/line/version/labels from here and never hardcode them.
 *
 * Backend (read at build time):
 *   EXPO_PUBLIC_API_URL = backend base URL (public, non-secret)
 */

/** Which barcode validator the app uses: server (server decides) or production (strict, client-side). */
export type ClientValidationMode = 'server' | 'production';

// Development builds (Expo Go) may use http:// for a local CellOS on the same Wi-Fi; release builds need https://.
const apiBaseUrl = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, { allowHttp: __DEV__ });

export const appConfig = {
  appName: 'Turno Factory',
  tagline: 'Smart Battery Cell Registration & Management',
  footerTagline: 'Industrial Asset Management',
  version: Constants.expoConfig?.version ?? '1.0.0',
  buildNumber: Constants.expoConfig?.android?.versionCode ?? 1,

  /** Which barcode validator is active. */
  validationMode: 'server' as ClientValidationMode,
  environmentLabel: 'LIVE',

  /** Storage wording shown in status pills. */
  storage: {
    name: 'Database',
    statusOnline: 'Ready',
    savedBadge: 'LIVE',
  },

  /** Backend API. The URL is public; secrets never live in the app. */
  api: {
    baseUrl: apiBaseUrl,
    readTimeoutMs: 20_000,
    writeTimeoutMs: 30_000,
    loginTimeoutMs: 20_000,
    /** Extra attempts after the first for transient failures */
    maxRetries: 2,
    retryBackoffMs: [800, 2000] as readonly number[],
    /** Stop retrying once this much total time has been spent */
    readBudgetMs: 45_000,
    writeBudgetMs: 95_000,
  },

  station: {
    id: 'A-12',
    name: 'Station A-12',
  },
  line: {
    id: '04',
    label: 'Line #04',
    description: 'Prismatic Cell Line',
  },

  scanner: {
    /** Primary expected format (visually identified on the label; not yet confirmed by decoding) */
    barcodeTypes: ['qr'] as ('qr' | 'datamatrix')[],
    /** DataMatrix is optional and must be verified on target devices before enabling */
    enableDataMatrix: false,
    /** Ignore the same payload for this long to avoid repeated processing */
    cooldownMs: 2500,
    /**
     * After a cell is found the green result stays on screen this long, then the scanner continues
     * automatically. 0 = always wait for the operator.
     */
    autoContinueMs: 1800,
    /** "Not found", invalid and failed-lookup cards (and the Edit page's "Cell found" banner) disappear after this long */
    messageDismissMs: 4000,
    /** Play a short sound on each scan result (in addition to vibration) */
    soundEnabled: true,
    /** Alignment hint under the frame. Text is config-driven until the real format is confirmed. */
    alignHint: 'ALIGN QR CODE',
    /** Hint chip text; reflects the active validation mode honestly */
    formatHint: 'Server validation active',
  },

  list: {
    /** Page size shown on the All Cells screen before "load more" */
    previewCount: 50,
  },

} as const;

/** Barcode types handed to the camera, honoring the optional DataMatrix flag. */
export function getScannerBarcodeTypes(): ('qr' | 'datamatrix')[] {
  const types = [...appConfig.scanner.barcodeTypes];
  if (appConfig.scanner.enableDataMatrix && !types.includes('datamatrix')) {
    types.push('datamatrix');
  }
  return types;
}
