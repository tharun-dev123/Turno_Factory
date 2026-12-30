import { resolveApiBaseUrl } from '../runtimeConfig';

describe('resolveApiBaseUrl', () => {
  const good = 'https://api.example.com';

  it('returns a clean https base URL without a trailing slash', () => {
    expect(resolveApiBaseUrl(good)).toBe(good);
    expect(resolveApiBaseUrl(`${good}/`)).toBe(good);
  });

  it('requires a valid https URL without query or fragment', () => {
    for (const bad of [undefined, '', 'not a url', 'http://api.example.com', `${good}?x=1`, `${good}#frag`]) {
      expect(() => resolveApiBaseUrl(bad)).toThrow(/EXPO_PUBLIC_API_URL/);
    }
  });

  it('accepts http:// only when allowHttp is set (development builds)', () => {
    expect(resolveApiBaseUrl('http://192.168.101.42:8000/', { allowHttp: true })).toBe('http://192.168.101.42:8000');
    expect(resolveApiBaseUrl(good, { allowHttp: true })).toBe(good);
    expect(() => resolveApiBaseUrl('http://192.168.101.42:8000')).toThrow(/https:\/\//);
    for (const bad of ['ftp://192.168.101.42', 'http://192.168.101.42:8000?x=1']) {
      expect(() => resolveApiBaseUrl(bad, { allowHttp: true })).toThrow(/EXPO_PUBLIC_API_URL/);
    }
  });
});
