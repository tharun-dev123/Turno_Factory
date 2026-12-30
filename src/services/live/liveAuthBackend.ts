import { appConfig } from '@/config/appConfig';

import type { AuthBackend, AuthTokenResult, UserRole } from '../contracts';
import { AuthError, BusyError, ForbiddenError, InternalError, NetworkError, TimeoutError, ValidationError } from '../errors';
import { getApiToken } from '../sessionStore';
import { resetLiveCellCache } from './liveCellRepository';

/**
 * Live sign-in against the CellOS backend, in two steps with the same work email and password:
 *
 * 1. `POST {API_URL}/auth/local` returns `{ email, role }` and an HttpOnly session cookie (`cell_app_session`,
 *    valid 8 hours) that every READ request (`GET /api/...`) uses. It returns no token and no expiry, so:
 *    - the cookie is kept by the phone's own cookie store (the native networking layer) and is sent on later requests;
 *    - `token` below is the cookie value when the platform exposes `Set-Cookie`, otherwise a marker, and is only
 *      what the app keeps in SecureStore to know it is signed in;
 *    - `expiresAt` is computed here from the backend's 8 hour session length.
 * 2. `POST {API_URL}/api/app/v1/sign-in` returns `{ token, expires_at, email, role }`: a Bearer token for the
 *    arrival app API, the only API that saves changes (ARRIVAL_API.md). The backend issues it only to accounts whose
 *    role may record arrivals (`403 not_allowed` otherwise).
 *
 * The app's role follows step 2: an account with a write token is `admin` (can edit), any other is `viewer`.
 * The backend checks the permission again on every save.
 */

const SESSION_COOKIE = 'cell_app_session';
/** Backend `SESSION_SECONDS` (8 hours). */
const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
/** Stored when the platform does not let the app read the Set-Cookie header. */
const COOKIE_JAR_MARKER = 'cookie-session';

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
    const write = await requestWriteToken(email, password);
    const token = readSessionCookie(response.headers.get('set-cookie')) ?? COOKIE_JAR_MARKER;
    const cookieExpiry = Date.now() + SESSION_LIFETIME_MS;
    // The app is signed in for as long as BOTH sessions last (the write token normally lasts longer).
    const expiry = write ? Math.min(cookieExpiry, write.expiresAt) : cookieExpiry;
    const role: UserRole = write ? 'admin' : 'viewer';
    const result: AuthTokenResult = {
      token,
      expiresAt: new Date(expiry).toISOString(),
      username: body.email,
      role,
    };
    if (write) result.apiToken = write.token;
    return result;
  },

  async logout() {
    resetLiveCellCache();
    // Best effort: the backend clears its cookie and ends the write token. The app's own session is cleared by the
    // caller regardless.
    const apiToken = await getApiToken();
    if (apiToken) {
      try {
        await fetch(`${appConfig.api.baseUrl}/api/app/v1/sign-out`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiToken}` },
        });
      } catch {
        // offline: the token expires on its own
      }
    }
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

/**
 * Step 2 of sign-in: the arrival API's write token. Returns null when this account may not save changes
 * (`403 not_allowed`) or the backend has no arrival API (`404`); the account then signs in read-only.
 * Any other failure fails the sign-in, so a temporary problem never silently turns an Admin into a Viewer.
 */
async function requestWriteToken(email: string, password: string): Promise<{ token: string; expiresAt: number } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), appConfig.api.loginTimeoutMs);
  let response: Response;
  try {
    response = await fetch(`${appConfig.api.baseUrl}/api/app/v1/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new TimeoutError();
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) {
    switch (response.status) {
      case 401:
        throw new AuthError('Incorrect email or password.', 'INVALID_CREDENTIALS');
      case 429:
        throw new AuthError('Too many sign-in attempts. Try again in 15 minutes.', 'LOCKED_OUT');
      case 502:
      case 503:
      case 504:
        throw new BusyError();
      default:
        throw new InternalError();
    }
  }

  let body: { token?: unknown; expires_at?: unknown };
  try {
    body = (await response.json()) as { token?: unknown; expires_at?: unknown };
  } catch {
    throw new NetworkError('The server sent an unreadable response. Please try again.');
  }
  const expiresAt = typeof body.expires_at === 'string' ? Date.parse(body.expires_at) : NaN;
  if (typeof body.token !== 'string' || body.token === '' || Number.isNaN(expiresAt)) {
    throw new NetworkError('The server sent an unexpected response. Please try again.');
  }
  return { token: body.token, expiresAt };
}
