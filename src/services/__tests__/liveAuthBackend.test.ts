import { AuthError, BusyError, ForbiddenError, InternalError, NetworkError } from '../errors';
import { liveAuthBackend, mapBackendRole, readSessionCookie } from '../live/liveAuthBackend';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('liveAuthBackend', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  it('posts the email and password with the app header and keeps cookies', async () => {
    fetchMock.mockResolvedValue(json(200, { email: 'v.tharun@turno.club', role: 'technician' }));
    await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/auth\/local$/);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['X-Cell-App']).toBe('local-pilot');
    expect(JSON.parse(init.body)).toEqual({ email: 'v.tharun@turno.club', password: 'secret' });
  });

  it('returns the email, a mapped role and an 8 hour expiry', async () => {
    fetchMock.mockResolvedValue(json(200, { email: 'v.tharun@turno.club', role: 'technician' }));
    const before = Date.now();
    const result = await liveAuthBackend.login('v.tharun@turno.club', 'secret');
    expect(result.username).toBe('v.tharun@turno.club');
    expect(result.role).toBe('viewer');
    expect(result.token).toBeTruthy();
    const lifetime = new Date(result.expiresAt).getTime() - before;
    expect(lifetime).toBeGreaterThan(7.9 * 3_600_000);
    expect(lifetime).toBeLessThanOrEqual(8 * 3_600_000 + 1000);
  });

  it('maps admin and owner to admin and everything else to viewer', () => {
    expect(mapBackendRole('owner')).toBe('admin');
    expect(mapBackendRole('Admin')).toBe('admin');
    expect(mapBackendRole('engineer')).toBe('viewer');
    expect(mapBackendRole(undefined)).toBe('viewer');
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

  it('logout never throws, even offline', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(liveAuthBackend.logout?.()).resolves.toBeUndefined();
  });
});
