import { appConfig } from '@/config/appConfig';

import { AuthError, BusyError, ForbiddenError, InternalError, NetworkError, NotFoundError, TimeoutError, ValidationError, isTransientError } from '../errors';
import { expireSession } from '../sessionStore';

/**
 * Read-only HTTP client for the CellOS backend. Requests carry the session cookie (kept by the phone's cookie
 * store after sign-in) and the `X-Cell-App` header the backend requires. Temporary failures are retried a few
 * times with a pause; the answer to a definite error (wrong input, no access) is never retried.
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

export async function apiGet<T>(path: string, query: Query = {}): Promise<T> {
  const url = buildUrl(path, query);
  const { maxRetries, retryBackoffMs, readBudgetMs } = appConfig.api;
  const started = Date.now();
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await getOnce<T>(url);
    } catch (error) {
      const pause = retryBackoffMs[Math.min(attempt, retryBackoffMs.length - 1)] ?? 1000;
      if (!isTransientError(error) || attempt >= maxRetries || Date.now() - started + pause > readBudgetMs) throw error;
      await sleep(pause);
    }
  }
}
