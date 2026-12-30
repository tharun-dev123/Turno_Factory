import { AuthError, BusyError, ForbiddenError, InternalError, NetworkError } from '../errors';
import { liveAuthBackend, readSessionCookie } from '../live/liveAuthBackend';
import { clearSession, writeSession } from '../sessionStore';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('liveAuthBackend', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  const cookieOk = () => json(200, { email: 'v.tharun@turno.club', role: 'owner' });
  const tokenOk = (expiresAt: string) => json(200, { token: 'app-token-1', expires_at: expiresAt, email: 'v.tharun@turno.club', role: 'owner' });

  it('posts the email and password with the app header and keeps cookies', async () => {
    fetchMock.mockResolvedValueOnce(cookieOk()).mockResolvedValueOnce(json(403, { code: 'not_allowed', detail: 'x' }));
    await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/auth\/local$/);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['X-Cell-App']).toBe('local-pilot');
    expect(JSON.parse(init.body)).toEqual({ email: 'v.tharun@turno.club', password: 'secret' });
  });

  it('signs in read-only with an 8 hour expiry when the account may not save (403 on the app sign-in)', async () => {
    fetchMock.mockResolvedValueOnce(cookieOk()).mockResolvedValueOnce(json(403, { code: 'not_allowed', detail: 'x' }));
    const before = Date.now();
    const result = await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    expect(result.username).toBe('v.tharun@turno.club');
    expect(result.role).toBe('viewer');
    expect(result.apiToken).toBeUndefined();
    expect(result.token).toBeTruthy();
    const lifetime = new Date(result.expiresAt).getTime() - before;
    expect(lifetime).toBeGreaterThan(7.9 * 3_600_000);
    expect(lifetime).toBeLessThanOrEqual(8 * 3_600_000 + 1000);
  });

  it('gets the write token from the app sign-in and is then an admin', async () => {
    const in30Days = new Date(Date.now() + 30 * 24 * 3_600_000).toISOString();
    fetchMock.mockResolvedValueOnce(cookieOk()).mockResolvedValueOnce(tokenOk(in30Days));
    const result = await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toMatch(/\/api\/app\/v1\/sign-in$/);
    expect(JSON.parse(init.body)).toEqual({ email: 'v.tharun@turno.club', password: 'secret' });
    expect(result.role).toBe('admin');
    expect(result.apiToken).toBe('app-token-1');
    // The app session ends with the shorter of the two: the 8 hour cookie.
    expect(new Date(result.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(8 * 3_600_000 + 1000);
  });

  it('ends the app session when the write token ends first', async () => {
    const inOneHour = new Date(Date.now() + 3_600_000).toISOString();
    fetchMock.mockResolvedValueOnce(cookieOk()).mockResolvedValueOnce(tokenOk(inOneHour));
    const result = await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    expect(result.expiresAt).toBe(new Date(Date.parse(inOneHour)).toISOString());
  });

  it('signs in read-only against a backend without the app API (404)', async () => {
    fetchMock.mockResolvedValueOnce(cookieOk()).mockResolvedValueOnce(json(404, { detail: 'Not Found' }));
    const result = await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    expect(result.role).toBe('viewer');
  });

  it('fails the sign-in when the app sign-in is temporarily unavailable, instead of signing in read-only', async () => {
    fetchMock.mockResolvedValueOnce(cookieOk()).mockResolvedValueOnce(json(503, {}));
    await expect(liveAuthBackend.login('v.tharun@turno.club', 'secret')).rejects.toBeInstanceOf(BusyError);
  });

  it('reads the session cookie value from Set-Cookie', () => {
    expect(readSessionCookie('cell_app_session=abc.def; HttpOnly; Path=/; Secure')).toBe('abc.def');
    expect(readSessionCookie('other=1')).toBeNull();
    expect(readSessionCookie(null)).toBeNull();
  });

  it.each([
    [401, AuthError, 'INVALID_CREDENTIALS'],
    [429, AuthError, 'LOCKED_OUT'],
  ])('maps HTTP %s to an AuthError', async (status, ErrorType, reason) => {
    fetchMock.mockResolvedValue(json(status, { detail: 'x' }));
    const error = await liveAuthBackend.login('a@turno.club', 'b').catch((e) => e);
    expect(error).toBeInstanceOf(ErrorType);
    expect(error.reason).toBe(reason);
  });

  it('maps 403, 503 and 500', async () => {
    fetchMock.mockResolvedValueOnce(json(403, { detail: 'HTTPS is required for sign-in' }));
    await expect(liveAuthBackend.login('a@turno.club', 'b')).rejects.toBeInstanceOf(ForbiddenError);
    fetchMock.mockResolvedValueOnce(json(503, {}));
    await expect(liveAuthBackend.login('a@turno.club', 'b')).rejects.toBeInstanceOf(BusyError);
    fetchMock.mockResolvedValueOnce(json(500, {}));
    await expect(liveAuthBackend.login('a@turno.club', 'b')).rejects.toBeInstanceOf(InternalError);
  });

  it('reports an unreachable server as a NetworkError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(liveAuthBackend.login('a@turno.club', 'b')).rejects.toBeInstanceOf(NetworkError);
  });

  it('logout ends the write token and the cookie session', async () => {
    await writeSession({ token: 't', username: 'u', role: 'admin', expiresAt: new Date(Date.now() + 60_000).toISOString(), apiToken: 'app-token-1' });
    fetchMock.mockResolvedValue(json(200, {}));
    await liveAuthBackend.logout?.();
    const [signOutUrl, signOutInit] = fetchMock.mock.calls[0];
    expect(signOutUrl).toMatch(/\/api\/app\/v1\/sign-out$/);
    expect(signOutInit.headers.Authorization).toBe('Bearer app-token-1');
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/auth\/logout$/);
    await clearSession();
  });

  it('logout never throws, even offline', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(liveAuthBackend.logout?.()).resolves.toBeUndefined();
  });
});
