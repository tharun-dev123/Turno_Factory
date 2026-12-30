import { summarizeBatches } from '../cellService';
import { AuthError, ConflictError, ForbiddenError, ValidationError } from '../errors';
import { DEFAULT_CHANGE_REASON, toArrivalBody } from '../live/arrivalMapper';
import { liveCellRepository, resetLiveCellCache } from '../live/liveCellRepository';
import { mapInspectionStatus, mapSupplierRow } from '../live/supplierMapper';
import { clearSession, readSession, writeSession } from '../sessionStore';

const row = (over: Record<string, unknown> = {}) => ({
  supplier: 'Trex Energy',
  received_date: '2026-10-23',
  pallet_id: 'QZPH202608160232',
  supplier_serial: '02KCBE516100DHG842108699',
  cell_no: '0001',
  maker_capacity_ah: 104.33854,
  maker_voltage_v: 3.28547,
  maker_acir_mohm: 0.373,
  maker_tested_at: '2026-08-13T01:11:35+05:30',
  arrival_voltage_v: 3.266,
  arrival_acir_mohm: 0.4,
  weight_kg: 1.868,
  inspection_status: 'Accepted',
  inspection_note: '',
  cell_id: 'GREATPOWER100:0001',
  capacity_ah: 101.842,
  dcir_90_mohm: 0.8923,
  dcir_50_mohm: 0.9927,
  dcir_20_mohm: 1.171,
  test_date: '2026-10-26',
  test_ended_at: '2026-10-25T00:37:26+05:30',
  pack_id: 'GREATPOWER100:0008',
  pack_label: 'WME5A1002611020008',
  ...over,
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('supplier row mapping', () => {
  it('maps a tested cell', () => {
    const cell = mapSupplierRow(row(), 'GREATPOWER100');
    expect(cell).toMatchObject({
      id: '02KCBE516100DHG842108699',
      batteryBarcode: '02KCBE516100DHG842108699',
      batchId: 'QZPH202608160232',
      serialNumber: 1,
      cellLocalNumber: '0001',
      cellWeightG: 1868,
      cellVoltageV: 3.266,
      acirMohm: 0.4,
      dischargeCapacity05CAh: 101.842,
      dcir20Mohm: 1.171,
      dcir50Mohm: 0.9927,
      dcir90Mohm: 0.8923,
      visualInspectionStatus: 'Accepted',
      manufacturer: 'GREAT POWER 100',
      remarks: null,
    });
  });

  it('keeps missing values null for an untested cell and carries the note', () => {
    const cell = mapSupplierRow(
      row({ cell_no: '', weight_kg: null, capacity_ah: null, dcir_20_mohm: null, test_ended_at: '', inspection_status: 'Rejected', inspection_note: 'Dented' }),
      'EVE230',
    );
    expect(cell).toMatchObject({ cellLocalNumber: null, cellWeightG: null, dischargeCapacity05CAh: null, dcir20Mohm: null, visualInspectionStatus: 'Rejected', remarks: 'Dented', manufacturer: 'EVE 230' });
  });

  it('maps statuses (Pending and unknown are Pending) and skips a row without a serial', () => {
    expect(mapInspectionStatus('accepted')).toBe('Accepted');
    expect(mapInspectionStatus('Pending')).toBe('Pending');
    expect(mapInspectionStatus(undefined)).toBe('Pending');
    expect(mapSupplierRow(row({ supplier_serial: ' ' }), 'EVE230')).toBeNull();
  });

  it('shows no manufacturer for an unknown make', () => {
    expect(mapSupplierRow(row(), 'OTHER500')?.manufacturer).toBeNull();
  });
});

describe('pallets as batches', () => {
  it('groups by pallet with no fixed capacity, newest first', () => {
    const a = mapSupplierRow(row({ pallet_id: 'P-OLD', supplier_serial: 'A1', received_date: '2026-09-01', test_ended_at: '' }), 'EVE230')!;
    const b = mapSupplierRow(row({ pallet_id: 'P-NEW', supplier_serial: 'B1', received_date: '2026-10-23', test_ended_at: '' }), 'EVE230')!;
    const c = mapSupplierRow(row({ pallet_id: 'P-NEW', supplier_serial: 'B2', received_date: '2026-10-23', test_ended_at: '' }), 'EVE230')!;
    const batches = summarizeBatches([a, b, c]);
    expect(batches.map((x) => x.id)).toEqual(['P-NEW', 'P-OLD']);
    expect(batches[0]).toMatchObject({ name: 'P-NEW', cellCount: 2, capacity: 2, tracksCapacity: false });
  });

  it('counts the cells of each status per pallet, listing every status (0 when none)', () => {
    const cell = (pallet: string, serial: string, status: string) =>
      mapSupplierRow(row({ pallet_id: pallet, supplier_serial: serial, inspection_status: status, test_ended_at: '' }), 'EVE230')!;
    const batches = summarizeBatches([
      cell('P1', 'S1', 'Accepted'),
      cell('P1', 'S2', 'Accepted'),
      cell('P1', 'S3', 'Rejected'),
      cell('P1', 'S4', 'Review'),
      cell('P1', 'S5', ''), // not inspected yet: Pending
      cell('P2', 'S6', 'Pending'),
    ]);
    const counts = Object.fromEntries(batches.map((b) => [b.id, b.statusCounts]));
    expect(counts.P1).toEqual({ Pending: 1, Review: 1, Accepted: 2, Rejected: 1 });
    expect(counts.P2).toEqual({ Pending: 1, Review: 0, Accepted: 0, Rejected: 0 });
    // The counts always add up to the batch's cells.
    for (const b of batches) expect(Object.values(b.statusCounts).reduce((x, y) => x + y, 0)).toBe(b.cellCount);
  });
});

describe('liveCellRepository', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    resetLiveCellCache();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  it('loads every make and every page', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const q = new URL(url, 'https://example.test').searchParams;
      const make = q.get('make') ?? 'EVE230';
      const page = Number(q.get('page'));
      return json({
        make,
        page,
        pages: make === 'EVE230' ? 2 : 1,
        makes: [{ make: 'EVE230', cells: 2 }, { make: 'GREATPOWER100', cells: 1 }],
        rows: [row({ supplier_serial: `${make}-${page}` })],
      });
    });
    const cells = await liveCellRepository.list();
    expect(cells.map((c) => c.id).sort()).toEqual(['EVE230-1', 'EVE230-2', 'GREATPOWER100-1']);
    // 1 (no make, = EVE230 p1) + EVE230 p2 + GREATPOWER100 p1
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('finds a cell by barcode from the loaded list, ignoring letter case', async () => {
    fetchMock.mockImplementation(async () => json({ make: 'EVE230', page: 1, pages: 1, makes: [{ make: 'EVE230' }], rows: [row()] }));
    expect((await liveCellRepository.findByBarcode('02kcbe516100dhg842108699'))?.id).toBe('02KCBE516100DHG842108699');
  });

  describe('a barcode that is not in the loaded list', () => {
    const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const listCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/suppliers')).length;
    const lookups = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/app/v1/arrival'));

    beforeEach(async () => {
      await writeSession({ token: 'cookie-session', username: 'v.tharun@turno.club', role: 'admin', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), apiToken: 'app-token-1' });
    });
    afterEach(async () => {
      await clearSession();
    });

    function serve(arrival: () => Response, rows: () => unknown[] = () => [row()]) {
      fetchMock.mockImplementation(async (url: string) => {
        if (url.includes('/api/app/v1/arrival')) return arrival();
        return json({ make: 'EVE230', page: 1, pages: 1, makes: [{ make: 'EVE230' }], rows: rows() });
      });
    }

    it('asks the backend about that one serial and does not reload the list when it is unknown (404)', async () => {
      serve(() => answer(404, { code: 'unknown_serial', detail: 'Serial NOPE is not in CellOS.' }));
      await liveCellRepository.list();
      const before = listCalls();
      expect(await liveCellRepository.findByBarcode(' nope ')).toBeNull();
      expect(listCalls()).toBe(before);
      const [url, init] = lookups()[0];
      expect(url).toMatch(/\/api\/app\/v1\/arrival\?serial=NOPE$/);
      expect(init.headers.Authorization).toBe('Bearer app-token-1');
    });

    it('reloads the list once when the backend knows the serial (added after the list loaded)', async () => {
      let rows: unknown[] = [row()];
      serve(() => answer(200, { serial: 'NEW-1', cell_no: '0002' }), () => rows);
      await liveCellRepository.list();
      rows = [row(), row({ supplier_serial: 'NEW-1', cell_no: '0002' })];
      const before = listCalls();
      expect((await liveCellRepository.findByBarcode('NEW-1'))?.id).toBe('NEW-1');
      expect(listCalls()).toBe(before + 1);
    });

    it('also reloads the list for a known serial the arrival API refuses (already tested)', async () => {
      let rows: unknown[] = [row()];
      serve(() => answer(409, { code: 'already_tested', detail: 'Already tested.' }), () => rows);
      await liveCellRepository.list();
      rows = [row(), row({ supplier_serial: 'OLD-1' })];
      expect((await liveCellRepository.findByBarcode('OLD-1'))?.id).toBe('OLD-1');
    });

    it('signs out instead of reloading when the token has ended (401)', async () => {
      serve(() => answer(401, { code: 'sign_in_again', detail: 'Sign in again.' }));
      await liveCellRepository.list();
      await expect(liveCellRepository.findByBarcode('NOPE')).rejects.toBeInstanceOf(AuthError);
    });
  });

  it('refuses create and delete (cells come from the supplier upload)', async () => {
    await expect(liveCellRepository.remove('x')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

/** An untested cell with no arrival values yet (status Pending). */
const pendingRow = () =>
  row({
    supplier_serial: '02KCBFD16100BGG9B2002403',
    cell_no: '1500',
    arrival_voltage_v: null,
    arrival_acir_mohm: null,
    weight_kg: null,
    inspection_status: 'Pending',
    cell_id: null,
    capacity_ah: null,
    dcir_90_mohm: null,
    dcir_50_mohm: null,
    dcir_20_mohm: null,
    test_ended_at: '',
  });

const REQUEST_ID = '8005224e-8e54-441c-ad35-4dd1730c7b63';
const measured = { cellVoltageV: 3.285, acirMohm: 0.39, cellWeightG: 1980, visualInspectionStatus: 'Accepted' as const, remarks: null };

describe('arrival body (POST /api/app/v1/arrival)', () => {
  const pending = mapSupplierRow(pendingRow(), 'GREATPOWER100')!;

  it('sends the measurements, the status and the cell no; weight in kg', () => {
    expect(toArrivalBody(pending, measured, REQUEST_ID)).toEqual({
      serial: '02KCBFD16100BGG9B2002403',
      cell_no: '1500',
      voltage_v: 3.285,
      acir_mohm: 0.39,
      weight_kg: 1.98,
      status: 'Accepted',
      note: '',
      reason: '',
      request_id: REQUEST_ID,
    });
  });

  it('needs all three measurements and a status other than Pending', () => {
    const error = (() => {
      try {
        toArrivalBody(pending, { visualInspectionStatus: 'Pending' }, REQUEST_ID);
      } catch (e) {
        return e as ValidationError;
      }
    })();
    expect(error).toBeInstanceOf(ValidationError);
    expect(Object.keys(error!.fieldErrors).sort()).toEqual(['acirMohm', 'cellVoltageV', 'cellWeightG', 'visualInspectionStatus']);
  });

  it.each([
    ['cellVoltageV', { cellVoltageV: 3.7 }],
    ['cellVoltageV', { cellVoltageV: 2.4 }],
    ['acirMohm', { acirMohm: 0 }],
    ['acirMohm', { acirMohm: 1.01 }],
    ['cellWeightG', { cellWeightG: 20_001 }],
  ])('refuses %s outside the backend limits', (field, change) => {
    expect(() => toArrivalBody(pending, { ...measured, ...change }, REQUEST_ID)).toThrow(ValidationError);
    try {
      toArrivalBody(pending, { ...measured, ...change }, REQUEST_ID);
    } catch (e) {
      expect(Object.keys((e as ValidationError).fieldErrors)).toEqual([field]);
    }
  });

  it('accepts the limits themselves', () => {
    expect(() => toArrivalBody(pending, { ...measured, cellVoltageV: 3.65, acirMohm: 1.0, cellWeightG: 20_000 }, REQUEST_ID)).not.toThrow();
    expect(() => toArrivalBody(pending, { ...measured, cellVoltageV: 2.5 }, REQUEST_ID)).not.toThrow();
  });

  it('refuses a change to the cell number or the test capacity instead of dropping it', () => {
    try {
      toArrivalBody(pending, { ...measured, cellLocalNumber: '9999', dischargeCapacity05CAh: 99 }, REQUEST_ID);
      throw new Error('expected a ValidationError');
    } catch (e) {
      expect(Object.keys((e as ValidationError).fieldErrors).sort()).toEqual(['cellLocalNumber', 'dischargeCapacity05CAh']);
    }
    // Unchanged values (the form always sends them) are fine.
    expect(() => toArrivalBody(pending, { ...measured, cellLocalNumber: '1500', dischargeCapacity05CAh: null }, REQUEST_ID)).not.toThrow();
  });

  it('sends the default reason when it replaces recorded values, and none for a first save', () => {
    const recorded = { ...pending, cellVoltageV: 3.285, acirMohm: 0.39, cellWeightG: 1980, visualInspectionStatus: 'Accepted' as const };
    expect(toArrivalBody(recorded, { ...measured, cellVoltageV: 3.29 }, REQUEST_ID).reason).toBe(DEFAULT_CHANGE_REASON);
    expect(toArrivalBody(pending, measured, REQUEST_ID).reason).toBe('');
  });
});

describe('liveCellRepository.update', () => {
  const fetchMock = jest.fn();
  const session = (apiToken?: string) =>
    writeSession({ token: 'cookie-session', username: 'v.tharun@turno.club', role: apiToken ? 'admin' : 'viewer', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), apiToken });

  beforeEach(async () => {
    fetchMock.mockReset();
    resetLiveCellCache();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await clearSession();
  });

  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  function serve(arrival: () => Response) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/app/v1/arrival')) return arrival();
      return json({ make: 'GREATPOWER100', page: 1, pages: 1, makes: [{ make: 'GREATPOWER100' }], rows: [pendingRow()] });
    });
  }

  it('posts the arrival with the Bearer token and returns the saved cell', async () => {
    await session('app-token-1');
    serve(() => answer(200, { saved: true, status: 'Accepted', measured_at: '2026-12-24T11:52:49+05:30', replaced: false }));

    const saved = await liveCellRepository.update('02KCBFD16100BGG9B2002403', { ...measured, requestId: REQUEST_ID });

    const [url, init] = fetchMock.mock.calls.find(([u]) => String(u).includes('/arrival'))!;
    expect(url).toMatch(/\/api\/app\/v1\/arrival$/);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer app-token-1');
    expect(JSON.parse(init.body)).toMatchObject({ serial: '02KCBFD16100BGG9B2002403', cell_no: '1500', weight_kg: 1.98, request_id: REQUEST_ID });
    expect(saved).toMatchObject({ cellVoltageV: 3.285, acirMohm: 0.39, cellWeightG: 1980, visualInspectionStatus: 'Accepted', updatedAt: '2026-12-24T06:22:49.000Z' });
    // The loaded list shows the saved values without reloading.
    expect((await liveCellRepository.getById('02KCBFD16100BGG9B2002403'))?.cellVoltageV).toBe(3.285);
  });

  it('refuses to save without a write token, without calling the arrival API', async () => {
    await session(undefined);
    serve(() => answer(200, {}));
    await expect(liveCellRepository.update('02KCBFD16100BGG9B2002403', measured)).rejects.toBeInstanceOf(ForbiddenError);
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/arrival'))).toBe(false);
  });

  it('reports an already tested cell as a conflict with the backend message', async () => {
    await session('app-token-1');
    serve(() => answer(409, { code: 'already_tested', detail: 'GREATPOWER100 cell 1500 is already tested.' }));
    const error = await liveCellRepository.update('02KCBFD16100BGG9B2002403', measured).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe('GREATPOWER100 cell 1500 is already tested.');
  });

  it('signs out when the token has ended (401)', async () => {
    await session('app-token-1');
    serve(() => answer(401, { code: 'sign_in_again', detail: 'Your sign-in has ended. Sign in again.' }));
    await expect(liveCellRepository.update('02KCBFD16100BGG9B2002403', measured)).rejects.toBeInstanceOf(AuthError);
    expect(await readSession()).toBeNull();
  });
});
