import { summarizeBatches } from '../cellService';
import { ForbiddenError } from '../errors';
import { liveCellRepository, resetLiveCellCache } from '../live/liveCellRepository';
import { mapInspectionStatus, mapSupplierRow } from '../live/supplierMapper';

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
      visualInspectionStatus: 'Good',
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

  it('maps statuses (Pending and unknown are Under Review) and skips a row without a serial', () => {
    expect(mapInspectionStatus('accepted')).toBe('Good');
    expect(mapInspectionStatus('Pending')).toBe('Under Review');
    expect(mapInspectionStatus(undefined)).toBe('Under Review');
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
    const calls = fetchMock.mock.calls.length;
    expect(await liveCellRepository.findByBarcode('NOPE')).toBeNull();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls); // a miss reloads once
  });

  it('refuses writes', async () => {
    await expect(liveCellRepository.remove('x')).rejects.toBeInstanceOf(ForbiddenError);
  });
});
