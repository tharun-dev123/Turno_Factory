/* global describe, it, expect, jest, beforeEach, afterEach */
const fs = require('fs');
const os = require('os');
const path = require('path');

const withDevCaTrust = require('../withDevCaTrust');
const { addNetworkSecurityConfig, buildNetworkSecurityConfig, validateCertificate } = withDevCaTrust;

const PEM = '-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUTEST\n-----END CERTIFICATE-----\n';
const DEBUG_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>
    <application android:usesCleartextTraffic="true" tools:targetApi="28" tools:ignore="GoogleAppIndexingWarning" tools:replace="android:usesCleartextTraffic" />
</manifest>
`;

describe('validateCertificate', () => {
  it('accepts one PEM certificate', () => {
    expect(validateCertificate(`\n${PEM}\n`)).toBe(PEM);
  });

  it('refuses a private key, nothing, or more than one certificate', () => {
    expect(() => validateCertificate(`${PEM}-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n`)).toThrow(/private key/);
    expect(() => validateCertificate('not a certificate')).toThrow(/exactly one/);
    expect(() => validateCertificate(PEM + PEM)).toThrow(/exactly one/);
  });
});

describe('buildNetworkSecurityConfig', () => {
  const xml = buildNetworkSecurityConfig();

  it('trusts the system CAs plus the dev CA', () => {
    expect(xml).toContain('<certificates src="system" />');
    expect(xml).toContain('<certificates src="@raw/cellos_dev_ca" />');
  });

  it('never trusts user-installed CAs and never relaxes checks', () => {
    expect(xml).not.toContain('src="user"');
    expect(xml).not.toMatch(/overridePins|debug-overrides/);
  });
});

describe('addNetworkSecurityConfig', () => {
  it('adds the attribute to <application> and keeps the rest', () => {
    const out = addNetworkSecurityConfig(DEBUG_MANIFEST);
    expect(out).toContain('<application android:networkSecurityConfig="@xml/network_security_config" android:usesCleartextTraffic="true"');
    expect(out).toContain('tools:replace="android:usesCleartextTraffic"');
  });

  it('is idempotent and refuses a different existing config', () => {
    const once = addNetworkSecurityConfig(DEBUG_MANIFEST);
    expect(addNetworkSecurityConfig(once)).toBe(once);
    expect(() => addNetworkSecurityConfig(DEBUG_MANIFEST.replace('<application', '<application android:networkSecurityConfig="@xml/other"'))).toThrow(
      /different/,
    );
  });
});

describe('the plugin on a generated project', () => {
  let root;
  const run = async (options) => {
    const config = withDevCaTrust({ name: 'test', slug: 'test' }, options);
    const mod = config.mods.android.dangerous;
    return mod({ ...config, modRequest: { projectRoot: root, platformProjectRoot: path.join(root, 'android'), introspect: false }, modResults: {} });
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'devca-'));
    for (const variant of ['main', 'debug']) {
      fs.mkdirSync(path.join(root, 'android/app/src', variant), { recursive: true });
      fs.writeFileSync(path.join(root, 'android/app/src', variant, 'AndroidManifest.xml'), variant === 'debug' ? DEBUG_MANIFEST : '<manifest><application android:name=".MainApplication" /></manifest>');
    }
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('writes the CA, the config and the manifest attribute into the debug source set only', async () => {
    fs.mkdirSync(path.join(root, 'certs'));
    fs.writeFileSync(path.join(root, 'certs/cellos-dev-ca.crt'), PEM);
    await run();
    const debug = path.join(root, 'android/app/src/debug');
    expect(fs.readFileSync(path.join(debug, 'res/raw/cellos_dev_ca.crt'), 'utf8')).toBe(PEM);
    expect(fs.readFileSync(path.join(debug, 'res/xml/network_security_config.xml'), 'utf8')).toBe(buildNetworkSecurityConfig());
    expect(fs.readFileSync(path.join(debug, 'AndroidManifest.xml'), 'utf8')).toContain('android:networkSecurityConfig="@xml/network_security_config"');
    // The main (release) manifest and resources are untouched.
    expect(fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).not.toContain('networkSecurityConfig');
    expect(fs.existsSync(path.join(root, 'android/app/src/main/res'))).toBe(false);
  });

  it('changes nothing (with a warning) when the certificate file is missing', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await run({ certificate: './certs/missing.crt' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not found'));
    expect(fs.readFileSync(path.join(root, 'android/app/src/debug/AndroidManifest.xml'), 'utf8')).toBe(DEBUG_MANIFEST);
    warn.mockRestore();
  });
});
