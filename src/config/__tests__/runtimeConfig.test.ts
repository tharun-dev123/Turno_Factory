import { resolveApiBaseUrl, resolveDataMode } from '../runtimeConfig';

describe('resolveDataMode', () => {
  it('accepts explicit live and mock values', () => {
    expect(resolveDataMode('live', false)).toBe('live');
    expect(resolveDataMode('mock', false)).toBe('mock');
    expect(resolveDataMode(' live ', true)).toBe('live');
  });

  it('defaults to mock only in development builds', () => {
    expect(resolveDataMode(undefined, true)).toBe('mock');
    expect(resolveDataMode('', true)).toBe('mock');
  });

  it('refuses to start a release build without an explicit mode (no silent mock fallback)', () => {
    expect(() => resolveDataMode(undefined, false)).toThrow(/EXPO_PUBLIC_DATA_MODE is not set/);
    expect(() => resolveDataMode('', false)).toThrow(/not set/);
  });

  it('rejects unknown values in every build', () => {
    expect(() => resolveDataMode('production', true)).toThrow(/must be "live" or "mock"/);
    expect(() => resolveDataMode('LIVE', false)).toThrow();
  });
});

describe('resolveApiBaseUrl', () => {
  const good = 'https://api.example.com';

  it('is empty in mock mode', () => {
    expect(resolveApiBaseUrl(undefined, 'mock')).toBe('');
    expect(resolveApiBaseUrl(good, 'mock')).toBe('');
  });

  it('accepts an https base URL in live mode and trims trailing slashes', () => {
    expect(resolveApiBaseUrl(good, 'live')).toBe(good);
    expect(resolveApiBaseUrl('https://192.168.100.194/', 'live')).toBe('https://192.168.100.194');
  });

  it('refuses a missing or malformed URL in live mode', () => {
    expect(() => resolveApiBaseUrl(undefined, 'live')).toThrow(/not set/);
    expect(() => resolveApiBaseUrl('', 'live')).toThrow(/not set/);
    for (const bad of [
      'http://api.example.com',
      'https://api.example.com/?x=1',
      'REPLACE_WITH_API_URL',
    ]) {
      expect(() => resolveApiBaseUrl(bad, 'live')).toThrow(/EXPO_PUBLIC_API_URL/);
    }
  });
});
