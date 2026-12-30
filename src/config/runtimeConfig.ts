/**
 * Pure helpers that turn build-time environment variables into validated configuration.
 * Kept separate from `appConfig` so they can be unit tested without reading the real environment.
 *
 * Only NON-secret values may be configured through `EXPO_PUBLIC_*` variables: they are embedded in the
 * app bundle and visible to anyone who has the APK. Credentials and signing secrets belong on the
 * backend, never here.
 */

/**
 * The URL must be an https:// base URL with no query or fragment.
 * `allowHttp` (development builds only, e.g. Expo Go on the office Wi-Fi) also accepts http://, so the app can call
 * a local CellOS directly (`http://<Mac IP>:8000`). Release builds always require https://.
 */
export function resolveApiBaseUrl(raw: string | undefined, { allowHttp = false }: { allowHttp?: boolean } = {}): string {
  const value = (raw ?? '').trim();
  if (value === '') {
    throw new Error('EXPO_PUBLIC_API_URL is not set. The app needs the backend base URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be a valid https:// base URL.');
  }
  const schemeOk = parsed.protocol === 'https:' || (allowHttp && parsed.protocol === 'http:');
  if (!schemeOk || parsed.search !== '' || parsed.hash !== '') {
    throw new Error(
      allowHttp
        ? 'EXPO_PUBLIC_API_URL must be an http:// or https:// base URL without a query or fragment.'
        : 'EXPO_PUBLIC_API_URL must be an https:// base URL without a query or fragment.',
    );
  }
  return value.replace(/\/+$/, '');
}
