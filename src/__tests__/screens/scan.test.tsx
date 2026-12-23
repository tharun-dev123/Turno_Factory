import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import ScanScreen from '@/app/(tabs)/scan';

import { login, logout } from '@/services/authService';
import { listCells } from '@/services/cellService';
import { renderScreen, testGlobals } from '@/testUtils/renderScreen';

/** Simulate the camera decoding a code. */
async function scan(payload: string) {
  await act(async () => {
    testGlobals.__cameraProps?.onBarcodeScanned?.({ data: payload });
  });
}

/** Run `fn` as if the scan cooldown had passed (the clock is moved forward, then restored). */
async function afterCooldown(fn: () => Promise<void>) {
  const realNow = Date.now;
  const offset = 3000;
  Date.now = () => realNow() + offset;
  try {
    await fn();
  } finally {
    Date.now = realNow;
  }
}

describe('Scan screen', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await login('Admin', 'admin@123');
  });

  it('shows the camera for a Viewer too', async () => {
    await logout();
    await login('Viewer', 'viewer@123');
    await renderScreen(<ScanScreen />);
    expect(await screen.findByTestId('camera')).toBeTruthy();
  });

  it('shows the camera and the manual entry button', async () => {
    await renderScreen(<ScanScreen />);
    expect(await screen.findByTestId('camera')).toBeTruthy();
    expect(await screen.findByLabelText('Enter barcode manually')).toBeTruthy();
  });

  it('finds an existing cell and opens its Edit Cell page straight away, without creating anything', async () => {
    await renderScreen(<ScanScreen />);
    await screen.findByTestId('camera');
    await scan('02KCBE516100DHG702113060'); // dummy-001
    await waitFor(() => expect(testGlobals.__router.push).toHaveBeenCalledTimes(1));
    expect(testGlobals.__router.push).toHaveBeenCalledWith({ pathname: '/cell/edit/[id]', params: { id: 'dummy-001', scanned: '1' } });

    // Nothing was registered, and no result card is left behind: the scanner is ready for the next scan.
    expect((await listCells()).length).toBe(20);
    expect(screen.queryByText('Cell Found')).toBeNull();
    expect(screen.getByTestId('scanner-frame-ready')).toBeTruthy();
    expect(typeof testGlobals.__cameraProps?.onBarcodeScanned).toBe('function');
  });

  it('shows "Cell Not Found" for an unknown barcode, saves nothing and does not open the Edit page', async () => {
    await renderScreen(<ScanScreen />);
    await screen.findByTestId('camera');
    await scan('BRAND-NEW-CELL-1');
    expect(await screen.findByText('Cell Not Found')).toBeTruthy();
    expect(screen.getByText('BRAND-NEW-CELL-1')).toBeTruthy();
    expect(testGlobals.__router.push).not.toHaveBeenCalled();
    expect((await listCells()).length).toBe(20);
  });

  it('does not open the Edit page for an invalid code', async () => {
    await renderScreen(<ScanScreen />);
    await screen.findByTestId('camera');
    await scan('   ');
    await screen.findByText('Invalid QR Code');
    expect(testGlobals.__router.push).not.toHaveBeenCalled();
  });

  it('opens the same cell again when it is scanned a second time', async () => {
    await renderScreen(<ScanScreen />);
    await screen.findByTestId('camera');
    await scan('02KCBE516100DHG702113060');
    await waitFor(() => expect(testGlobals.__router.push).toHaveBeenCalledTimes(1));
    await afterCooldown(() => scan('02KCBE516100DHG702113060'));
    await waitFor(() => expect(testGlobals.__router.push).toHaveBeenCalledTimes(2));
  });

  it('shows Invalid QR Code for an empty payload and lets the operator retry', async () => {
    await renderScreen(<ScanScreen />);
    await screen.findByTestId('camera');
    await scan('   ');
    expect(await screen.findByText('Invalid QR Code')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retry Scan'));
    await waitFor(() => expect(screen.queryByText('Invalid QR Code')).toBeNull());
  });

  it('looks up a manually entered barcode and opens the cell', async () => {
    await renderScreen(<ScanScreen />);
    await fireEvent.press(await screen.findByLabelText('Enter barcode manually'));
    await fireEvent.changeText(await screen.findByLabelText('Battery barcode'), '02KCBE516100CHG702021596');
    await fireEvent.press(screen.getByLabelText('Find Cell'));
    await waitFor(() => expect(testGlobals.__router.push).toHaveBeenCalledWith({ pathname: '/cell/edit/[id]', params: { id: 'dummy-002', scanned: '1' } }));
  });

  describe('scanner states', () => {
    it('starts in the ready state with the alignment hint', async () => {
      await renderScreen(<ScanScreen />);
      expect(await screen.findByTestId('scanner-frame-ready')).toBeTruthy();
      expect(screen.getByLabelText('Scanner status: ALIGN QR CODE')).toBeTruthy();
    });

    it('shows amber for a cell that is not found and red for an invalid code', async () => {
      await renderScreen(<ScanScreen />);
      await screen.findByTestId('camera');
      await scan('UNKNOWN-CELL-7');
      expect(await screen.findByTestId('scanner-frame-notFound')).toBeTruthy();
      expect(screen.getByLabelText('Scanner status: CELL NOT FOUND')).toBeTruthy();
      expect(screen.getByTestId('scan-result-header-warning')).toBeTruthy();
      expect(screen.queryByText('Continuing to the next scan automatically')).toBeNull();

      await fireEvent.press(screen.getByLabelText('Scan Next Cell'));
      await scan('   ');
      expect(await screen.findByTestId('scanner-frame-invalid')).toBeTruthy();
      expect(screen.getByTestId('scan-result-header-danger')).toBeTruthy();
    });

    it('pauses the camera while a result is on screen, so the result is not overwritten', async () => {
      await renderScreen(<ScanScreen />);
      await screen.findByTestId('camera');
      await scan('UNKNOWN-CELL-7'); // not found: a result stays on screen
      await screen.findByText('Cell Not Found');
      expect(testGlobals.__cameraProps?.onBarcodeScanned).toBeUndefined();

      // Even a late read of the same or another code must not change the result.
      await afterCooldown(() => scan('UNKNOWN-CELL-7'));
      await scan('02KCBE516100DHG702113060');
      expect(screen.getByText('Cell Not Found')).toBeTruthy();
      expect(testGlobals.__router.push).not.toHaveBeenCalled();
    });

    it('is ready again right after a cell is found, and waits for the operator when it is not found', async () => {
      await renderScreen(<ScanScreen />);
      await screen.findByTestId('camera');
      await scan('02KCBE516100DHG702113060');
      await waitFor(() => expect(testGlobals.__router.push).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('scanner-frame-ready')).toBeTruthy();
      expect(typeof testGlobals.__cameraProps?.onBarcodeScanned).toBe('function');

      await scan('UNKNOWN-CELL-7');
      await screen.findByText('Cell Not Found');
      await new Promise((r) => setTimeout(r, 2200));
      expect(screen.getByText('Cell Not Found')).toBeTruthy();
    }, 15000);

    it('clears a "not found" card by itself after 4 seconds', async () => {
      await renderScreen(<ScanScreen />);
      await screen.findByTestId('camera');
      await scan('UNKNOWN-CELL-7');
      await screen.findByText('Cell Not Found');
      await waitFor(() => expect(screen.queryByText('Cell Not Found')).toBeNull(), { timeout: 6000 });
      expect(screen.getByTestId('scanner-frame-ready')).toBeTruthy();
      expect(typeof testGlobals.__cameraProps?.onBarcodeScanned).toBe('function');
    }, 15000);

    it('vibrates on detection and plays the success sound when a cell is found', async () => {
      const Haptics = jest.requireMock('expo-haptics');
      const players = (globalThis as unknown as { __audioPlayers: { play: jest.Mock }[] }).__audioPlayers;
      await renderScreen(<ScanScreen />);
      await screen.findByTestId('camera');
      players.forEach((p) => p.play.mockClear());
      await scan('02KCBE516100DHG702113060');
      await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith('success'));
      expect(Haptics.impactAsync).toHaveBeenCalled();
      await waitFor(() => expect(players.some((p) => p.play.mock.calls.length > 0)).toBe(true));
    });
  });
});
