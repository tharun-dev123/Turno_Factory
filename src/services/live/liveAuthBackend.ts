import { appConfig } from '@/config/appConfig';

import type { AuthBackend, AuthTokenResult, UserRole } from '../contracts';
import { AuthError, BusyError, ForbiddenError, InternalError, NetworkError, TimeoutError, ValidationError } from '../errors';
import { resetLiveCellCache } from './liveCellRepository';

/**
 * Live sign-in against the CellOS backend: `POST {API_URL}/auth/local` with the work email and password.
 *
 * What the backend returns: `{ email, role }` and an HttpOnly session cookie (`cell_app_session`, valid 8 hours).
 * It returns no token and no expiry, so:
 * - the cookie is kept by the phone's own cookie store (the native networking layer) and is sent on later requests;
 * - `token` below is the cookie value when the platform exposes `Set-Cookie`, otherwise a marker, and is only
 *   what the app keeps in SecureStore to know it is signed in;
 * - `expiresAt` is computed here from the backend's 8 hour session length.
 */

const SESSION_COOKIE = 'cell_app_session';
/** Backend `SESSION_SECONDS` (8 hours). */
const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
/** Stored when the platform does not let the app read the Set-Cookie header. */
const COOKIE_JAR_MARKER = 'cookie-session';

/**
 * Backend roles that get the Admin UI (Scan tab, edit). Demo setting: the exact role values are not confirmed yet,
 * so 'admin' and 'owner' are assumed. Saving still needs the backend write API. Trim this list once roles are known.
 */
const ADMIN_BACKEND_ROLES: readonly string[] = ['admin', 'owner'];

export function mapBackendRole(role: unknown): UserRole {
  return typeof role === 'string' && ADMIN_BACKEND_ROLES.includes(role.trim().toLowerCase()) ? 'admin' : 'viewer';
}

/** The session cookie's value from a Set-Cookie header, or null when it is not there. */
export function readSessionCookie(setCookie: string | null): string | null {
  if (!setCookie) return null;
  const match = new RegExp(`(?:^|[,;]\\s*)${SESSION_COOKIE}=([^;,\\s]+)`).exec(setCookie);
  return match ? match[1] : null;
}

/** The backend's `detail` text (FastAPI): a string, or a list of validation problems. */
async function readDetail(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    const detail = (body as { detail?: unknown } | null)?.detail;
    return typeof detail === 'string' ? detail : null;
  } catch {
    return null;
  }
}

export const liveAuthBackend: AuthBackend = {
  async login(email, password) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), appConfig.api.loginTimeoutMs);
    let response: Response;
    try {
      response = await fetch(`${appConfig.api.baseUrl}/auth/local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Cell-App': 'local-pilot' },
        body: JSON.stringify({ email, password }),
        credentials: 'include',
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw new TimeoutError();
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const detail = await readDetail(response);
      switch (response.status) {
        case 401:
          throw new AuthError('Incorrect email or password.', 'INVALID_CREDENTIALS');
        case 429:
          throw new AuthError('Too many sign-in attempts. Try again in 15 minutes.', 'LOCKED_OUT');
        case 403:
          throw new ForbiddenError(detail ?? 'This account cannot sign in to the app.');
        case 422:
          throw new ValidationError('Enter a valid work email and password.', { username: 'Enter a valid email.' });
        case 502:
        case 503:
        case 504:
          throw new BusyError();
        default:
          throw new InternalError();
      }
    }

    let body: { email?: unknown; role?: unknown };
    try {
      body = (await response.json()) as { email?: unknown; role?: unknown };
    } catch {
      throw new NetworkError('The server sent an unreadable response. Please try again.');
    }
    if (typeof body.email !== 'string' || body.email === '') {
      throw new NetworkError('The server sent an unexpected response. Please try again.');
    }

    resetLiveCellCache();
    const token = readSessionCookie(response.headers.get('set-cookie')) ?? COOKIE_JAR_MARKER;
    const result: AuthTokenResult = {
      token,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS).toISOString(),
      username: body.email,
      role: mapBackendRole(body.role),
    };
    return result;
  },

  async logout() {
    resetLiveCellCache();
    // Best effort: the backend clears its cookie. The app's own session is cleared by the caller regardless.
    try {
      await fetch(`${appConfig.api.baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { 'X-Cell-App': 'local-pilot' },
        credentials: 'include',
      });
    } catch {
      // offline: nothing more to do
    }
  },
};
