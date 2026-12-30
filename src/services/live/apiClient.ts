import { appConfig } from '@/config/appConfig';

import {
  AuthError,
  BusyError,
  ConflictError,
  ForbiddenError,
  InternalError,
  NetworkError,
  NotFoundError,
  TimeoutError,
  ValidationError,
  isTransientError,
} from '../errors';
import { expireSession, getApiToken } from '../sessionStore';

/**
 * HTTP client for the CellOS backend.
 *
 * Reads (`apiGet`) carry the session cookie (kept by the phone's cookie store after sign-in) and the `X-Cell-App`
 * header the backend requires.
 * Writes (`appPost`) go to the arrival app API (`/api/app/v1/...`), which uses the Bearer token issued at sign-in
 * instead of the cookie, and answers errors as `{ code, detail }` (CellOS ARRIVAL_API.md).
 *
 * Temporary failures are retried a few times with a pause; the answer to a definite error (wrong input, no access)
 * is never retried. Writes are only retried because every save carries a `request_id`: the backend saves once.
 */

type Query = Record<string, string | number | undefined>;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function buildUrl(path: string, query: Query): string {
  const parts = Object.entries(query)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return `${appConfig.api.baseUrl}${path}${parts.length > 0 ? `?${parts.join('&')}` : ''}`;
}

async function readDetail(response: Response): Promise<string | null> {
  try {
    const detail = ((await response.json()) as { detail?: unknown } | null)?.detail;
    return typeof detail === 'string' ? detail : null;
  } catch {
    return null;
  }
}

async function getOnce<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), appConfig.api.readTimeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Cell-App': 'local-pilot' },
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
        await expireSession();
        throw new AuthError('Your session has expired. Please sign in again.', 'TOKEN_EXPIRED');
      case 403:
        throw new ForbiddenError(detail ?? undefined);
      case 404:
        throw new NotFoundError(detail ?? undefined);
      case 422:
        throw new ValidationError(detail ?? 'The request was not accepted.');
      case 429:
      case 502:
      case 503:
      case 504:
        throw new BusyError();
      default:
        throw new InternalError();
    }
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new NetworkError('The server sent an unreadable response. Please try again.');
  }
}

async function withRetries<T>(attemptOnce: () => Promise<T>, budgetMs: number): Promise<T> {
  const { maxRetries, retryBackoffMs } = appConfig.api;
  const started = Date.now();
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await attemptOnce();
    } catch (error) {
      const pause = retryBackoffMs[Math.min(attempt, retryBackoffMs.length - 1)] ?? 1000;
      if (!isTransientError(error) || attempt >= maxRetries || Date.now() - started + pause > budgetMs) throw error;
      await sleep(pause);
    }
  }
}

export async function apiGet<T>(path: string, query: Query = {}): Promise<T> {
  const url = buildUrl(path, query);
  return withRetries(() => getOnce<T>(url), appConfig.api.readBudgetMs);
}


async function readAppError(response: Response): Promise<{ code: string; detail: string | null }> {
  try {
    const body = (await response.json()) as { code?: unknown; detail?: unknown } | null;
    return {
      code: typeof body?.code === 'string' ? body.code : '',
      detail: typeof body?.detail === 'string' ? body.detail : null,
    };
  } catch {
    return { code: '', detail: null };
  }
}

/** Turns an arrival API error (`{ code, detail }`) into the app's typed error. */
async function appError(response: Response): Promise<Error> {
  const { detail } = await readAppError(response);
  switch (response.status) {
    case 400:
      return new ValidationError(detail ?? 'The request was not accepted.');
    case 401:
      await expireSession();
      return new AuthError(detail ?? 'Your session has expired. Please sign in again.', 'TOKEN_EXPIRED');
    case 403:
      return new ForbiddenError(detail ?? undefined);
    case 404:
      return new NotFoundError(detail ?? undefined);
    case 409:
      // cell_no_mismatch, already_tested, no_cell_no, request_reused, reason_required: the cell is not in the state
      // the app thought (for example its values were recorded by someone else after the list loaded).
      return new ConflictError(detail ?? undefined);
    case 429:
    case 502:
    case 503:
    case 504:
      return new BusyError(detail ?? undefined);
    default:
      return new InternalError();
  }
}

async function postOnce<T>(url: string, body: unknown): Promise<T> {
  const token = await getApiToken();
  if (!token) throw new ForbiddenError('This account cannot save changes from the app. Sign out and sign in again, or ask the owner.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), appConfig.api.writeTimeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new TimeoutError();
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw await appError(response);
  try {
    return (await response.json()) as T;
  } catch {
    throw new NetworkError('The server sent an unreadable response. Please try again.');
  }
}

async function appGetOnce<T>(url: string): Promise<T> {
  const token = await getApiToken();
  if (!token) throw new ForbiddenError('This account cannot use the arrival app API. Sign out and sign in again, or ask the owner.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), appConfig.api.readTimeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new TimeoutError();
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw await appError(response);
  try {
    return (await response.json()) as T;
  } catch {
    throw new NetworkError('The server sent an unreadable response. Please try again.');
  }
}

/** GET from the arrival app API with the Bearer token (errors as `{ code, detail }`). */
export async function appGet<T>(path: string, query: Query = {}): Promise<T> {
  const url = buildUrl(path, query);
  return withRetries(() => appGetOnce<T>(url), appConfig.api.readBudgetMs);
}

/** POST to the arrival app API with the Bearer token. The body must carry its own `request_id`. */
export async function appPost<T>(path: string, body: unknown): Promise<T> {
  const url = buildUrl(path, {});
  return withRetries(() => postOnce<T>(url, body), appConfig.api.writeBudgetMs);
}
