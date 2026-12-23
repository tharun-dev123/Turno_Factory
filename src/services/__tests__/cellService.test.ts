import AsyncStorage from '@react-native-async-storage/async-storage';

// NOTE: services are re-loaded per test with jest.isolateModules, so error classes differ between loads;
// errors are asserted by their stable `code` instead of instanceof.

type CellServiceModule = typeof import('../cellService');

/** Load a fresh copy of the service + mock repository (fresh in-memory cache, same AsyncStorage). */
function loadService(): CellServiceModule {
  let service!: CellServiceModule;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- isolateModules needs a synchronous require
    service = require('../cellService');
  });
  return service;
}

describe('cellService (mock data source)', () => {
  let svc: CellServiceModule;

  beforeEach(async () => {
    await AsyncStorage.clear();
    svc = loadService();
  });

  describe('read / list / search / stats', () => {
    it('seeds about 20 realistic cells, newest first', async () => {
      const cells = await svc.listCells();
      expect(cells).toHaveLength(20);
      expect(cells[0].serialNumber).toBe(20);
      expect(cells[19].serialNumber).toBe(1);
    });

    it('includes complete records, records with missing measurements, and varied statuses', async () => {
      const cells = await svc.listCells();
      expect(cells.some((c) => c.cellWeightG !== null && c.dcir90Mohm !== null)).toBe(true);
      expect(cells.some((c) => c.cellWeightG === null && c.cellLocalNumber === null)).toBe(true);
      expect(new Set(cells.map((c) => c.qcStatus)).size).toBeGreaterThan(1);
      expect(new Set(cells.map((c) => c.visualInspectionStatus)).size).toBeGreaterThan(1);
    });

    it('gets a cell by id and throws NotFoundError for unknown ids', async () => {
      const cell = await svc.getCell('dummy-001');
      expect(cell.serialNumber).toBe(1);
      await expect(svc.getCell('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('searches by partial barcode, case-insensitively', async () => {
      const results = await svc.searchCells('chg702022741');
      expect(results.map((c) => c.batteryBarcode)).toEqual(['02KCBE516100CHG702022741']);
    });

    it('searches by serial number in several forms', async () => {
      for (const q of ['#001', '001', '1', 'Serial #1']) {
        const results = await svc.searchCells(q);
        expect(results.some((c) => c.serialNumber === 1)).toBe(true);
      }
    });

    it('returns everything for an empty query and nothing for no match', async () => {
      expect(await svc.searchCells('   ')).toHaveLength(20);
      expect(await svc.searchCells('ZZZ-NO-MATCH')).toEqual([]);
    });

    it('reports stats', async () => {
      const stats = await svc.getStats();
      expect(stats.total).toBe(20);
      expect(stats.addedLast24h).toBeGreaterThan(0);
      expect(stats.addedToday).toBeGreaterThanOrEqual(0);
    });
  });

  describe('batches', () => {
    it('groups the seeded cells into batches, newest batch first', async () => {
      const batches = svc.summarizeBatches(await svc.listCells());
      expect(batches.map((b) => [b.id, b.cellCount])).toEqual([
        ['batch-002', 6],
        ['batch-001', 14],
      ]);
      expect(batches[0].name).toBe('Batch 002');
    });

    it('the full demo seed has 6 batches, two full and four partly filled, with unique barcodes', async () => {
      const previous = process.env.EXPO_PUBLIC_MOCK_SEED;
      process.env.EXPO_PUBLIC_MOCK_SEED = 'full';
      try {
        const full = loadService();
        const cells = await full.listCells();
        const batches = full.summarizeBatches(cells);
        expect(cells).toHaveLength(460);
        expect((await full.getBatchesOverview()).stats).toEqual({ totalBatches: 6, totalCells: 460, totalCapacity: 720 });
        expect(batches.map((b) => [b.id, b.cellCount])).toEqual([
          ['batch-006', 25],
          ['batch-005', 45],
          ['batch-004', 60],
          ['batch-003', 90],
          ['batch-002', 120],
          ['batch-001', 120],
        ]);
        expect(new Set(cells.map((c) => c.batteryBarcode)).size).toBe(cells.length);
        expect(cells.every((c) => !['Damaged', 'Rejected'].includes(c.visualInspectionStatus) || (c.remarks ?? '') !== '')).toBe(true);
        // Complete batches (001, 002) have no cell left Under Review; batches still filling do.
        const complete = new Set(batches.filter((b) => b.cellCount >= b.capacity).map((b) => b.id));
        expect(complete).toEqual(new Set(['batch-001', 'batch-002']));
        expect(cells.filter((c) => complete.has(c.batchId ?? '')).some((c) => c.visualInspectionStatus === 'Under Review')).toBe(false);
        expect(cells.filter((c) => !complete.has(c.batchId ?? '')).some((c) => c.visualInspectionStatus === 'Under Review')).toBe(true);
        // The newest batch still has room, so the next scan goes into it.
        const created = await full.createCell({ rawPayload: '02KCBE516100CHG702099001', source: 'scan' });
        expect(created.batchId).toBe('batch-006');
      } finally {
        process.env.EXPO_PUBLIC_MOCK_SEED = previous;
      }
    });

    it('searches batches by id and filters them by manufacturer', async () => {
      const batches = svc.summarizeBatches(await svc.listCells());
      const ids = (list: { id: string }[]) => list.map((b) => b.id);
      expect(svc.filterBatches(batches, '', null)).toBe(batches);
      for (const query of ['2', '002', 'batch 2', 'Batch-002', ' BATCH 002 ']) expect(ids(svc.filterBatches(batches, query, null))).toEqual(['batch-002']);
      expect(svc.filterBatches(batches, '999', null)).toEqual([]);
      // Batch 001 holds sample cells from both manufacturers; Batch 002 has none set.
      expect(ids(svc.filterBatches(batches, '', 'EVE 230'))).toEqual(['batch-001']);
      expect(ids(svc.filterBatches(batches, '', 'GREAT POWER 100'))).toEqual(['batch-001']);
      expect(svc.filterBatches(batches, '002', 'EVE 230')).toEqual([]); // both must match
    });

    it('in the full demo seed each generated batch has one manufacturer', async () => {
      const previous = process.env.EXPO_PUBLIC_MOCK_SEED;
      process.env.EXPO_PUBLIC_MOCK_SEED = 'full';
      try {
        const full = loadService();
        const batches = full.summarizeBatches(await full.listCells());
        const byId = Object.fromEntries(batches.map((b) => [b.id, b.manufacturers]));
        expect(byId['batch-003']).toEqual(['GREAT POWER 100']);
        expect(byId['batch-004']).toEqual(['EVE 230']);
        expect(full.filterBatches(batches, '', 'EVE 230').map((b) => b.id)).toEqual(['batch-006', 'batch-004', 'batch-002', 'batch-001']);
      } finally {
        process.env.EXPO_PUBLIC_MOCK_SEED = previous;
      }
    });

    it('returns totals and the cells of a single batch', async () => {
      const { batches, stats } = await svc.getBatchesOverview();
      expect(stats).toEqual({ totalBatches: batches.length, totalCells: 20, totalCapacity: batches.length * 120 });
      const cells = await svc.listCells();
      expect(svc.cellsInBatch(cells, 'batch-002')).toHaveLength(6);
      expect(svc.cellsInBatch(cells, 'batch-001')).toHaveLength(14);
    });

    it('puts a newly registered cell into the newest batch while it has room', async () => {
      const created = await svc.createCell({ rawPayload: '02KCBE516100CHG702099001', source: 'scan' });
      expect(created.batchId).toBe('batch-002');
    });
  });

  describe('create / registerScan', () => {
    it('registers a new payload, preserving the raw payload and tagging development validation', async () => {
      const raw = '  NEW-CELL-001\n';
      const outcome = await svc.registerScan(raw, 'scan');
      expect(outcome.status).toBe('registered');
      if (outcome.status !== 'registered') return;
      expect(outcome.cell.batteryBarcode).toBe('NEW-CELL-001');
      expect(outcome.cell.rawPayload).toBe(raw);
      expect(outcome.cell.validationMode).toBe('development');
      expect(outcome.cell.serialNumber).toBe(21);
      expect(outcome.cell.stationId).toBe('A-12');
      expect(outcome.cell.lineId).toBe('04');
      expect(await svc.isBarcodeRegistered('NEW-CELL-001')).toBe(true);
    });

    it('stores no raw payload for manual entry', async () => {
      const outcome = await svc.registerScan('MANUAL-1', 'manual');
      expect(outcome.status === 'registered' && outcome.cell.rawPayload).toBeNull();
    });

    it('rejects an already registered barcode as a duplicate and keeps scanning possible', async () => {
      const outcome = await svc.registerScan('02KCBE516100DHG702113060', 'scan');
      expect(outcome.status).toBe('duplicate');
      if (outcome.status === 'duplicate') expect(outcome.existing?.serialNumber).toBe(1);
      expect(await svc.listCells()).toHaveLength(20);
      const next = await svc.registerScan('ANOTHER-NEW', 'scan');
      expect(next.status).toBe('registered');
    });

    it('treats two identical simultaneous scans atomically (one registers, one is duplicate)', async () => {
      const [a, b] = await Promise.all([svc.registerScan('RACE-1', 'scan'), svc.registerScan('RACE-1', 'scan')]);
      expect([a.status, b.status].sort()).toEqual(['duplicate', 'registered']);
      expect(await svc.listCells()).toHaveLength(21);
    });

    it('reports an empty payload as invalid without creating a record', async () => {
      const outcome = await svc.registerScan('   ', 'scan');
      expect(outcome.status).toBe('invalid');
      expect(await svc.listCells()).toHaveLength(20);
    });

    it('createCell throws typed errors', async () => {
      await expect(svc.createCell({ rawPayload: '', source: 'manual' })).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(svc.createCell({ rawPayload: '02KCBE516100DHG702113060', source: 'scan' })).rejects.toMatchObject({ code: 'DUPLICATE_BARCODE' });
      await expect(
        svc.createCell({ rawPayload: 'X-NEG', source: 'scan', cellWeightG: -1 }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    });
  });

  describe('lookupScan', () => {
    it('finds an existing cell by its barcode without creating anything', async () => {
      const outcome = await svc.lookupScan('02KCBE516100DHG702113060');
      expect(outcome).toMatchObject({ status: 'found', cell: { id: 'dummy-001', batchId: 'batch-001' } });
      expect(await svc.listCells()).toHaveLength(20);
    });

    it('reports an unknown barcode as not found and an empty one as invalid, saving nothing', async () => {
      expect(await svc.lookupScan('UNKNOWN-1')).toEqual({ status: 'not_found', barcode: 'UNKNOWN-1', rawPayload: 'UNKNOWN-1' });
      expect(await svc.lookupScan('   ')).toMatchObject({ status: 'invalid' });
      expect(await svc.listCells()).toHaveLength(20);
    });
  });

  describe('update', () => {
    it('updates editable fields and bumps updatedAt, leaving serial and barcode alone', async () => {
      const before = await svc.getCell('dummy-001');
      const after = await svc.updateCell('dummy-001', {
        cellWeightG: 3200.5,
        remarks: '  Checked by QA  ',
        cellLocalNumber: '',
      });
      expect(after.cellWeightG).toBe(3200.5);
      expect(after.remarks).toBe('Checked by QA');
      expect(after.cellLocalNumber).toBeNull();
      expect(after.serialNumber).toBe(before.serialNumber);
      expect(after.batteryBarcode).toBe(before.batteryBarcode);
      expect(after.updatedAt >= before.updatedAt).toBe(true);
    });

    it('rejects invalid field values with field errors', async () => {
      await expect(svc.updateCell('dummy-001', { cellVoltageV: -3 })).rejects.toMatchObject({
        fieldErrors: { cellVoltageV: expect.any(String) },
      });
      await expect(svc.updateCell('dummy-001', { acirMohm: Number.NaN })).rejects.toMatchObject({ code: 'VALIDATION' });
    });

    it('changes the barcode through newBarcode, preserving the raw payload', async () => {
      const updated = await svc.updateCell('dummy-001', { newBarcode: { rawPayload: 'RESCANNED-1', source: 'scan' } });
      expect(updated.batteryBarcode).toBe('RESCANNED-1');
      expect(updated.rawPayload).toBe('RESCANNED-1');
    });

    it('rejects changing the barcode to one owned by another cell', async () => {
      await expect(
        svc.updateCell('dummy-001', { newBarcode: { rawPayload: '02KCBE516100CHG702021596', source: 'manual' } }),
      ).rejects.toMatchObject({ code: 'DUPLICATE_BARCODE' });
    });

    it('allows re-saving a cell with its own barcode', async () => {
      const cell = await svc.getCell('dummy-001');
      const updated = await svc.updateCell('dummy-001', {
        newBarcode: { rawPayload: cell.batteryBarcode, source: 'scan' },
      });
      expect(updated.batteryBarcode).toBe(cell.batteryBarcode);
    });

    it('throws NotFoundError for unknown ids', async () => {
      await expect(svc.updateCell('nope', { cellWeightG: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('delete', () => {
    it('deletes a cell and does not reuse its serial number', async () => {
      await svc.deleteCell('dummy-020');
      await expect(svc.getCell('dummy-020')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await svc.listCells()).toHaveLength(19);

      const outcome = await svc.registerScan('AFTER-DELETE', 'scan');
      expect(outcome.status === 'registered' && outcome.cell.serialNumber).toBe(21);
    });

    it('throws NotFoundError when deleting an unknown cell', async () => {
      await expect(svc.deleteCell('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('persistence', () => {
    it('keeps created, edited and deleted records after an app restart', async () => {
      await svc.registerScan('PERSIST-1', 'scan');
      await svc.updateCell('dummy-002', { cellWeightG: 1234.5 });
      await svc.deleteCell('dummy-003');

      const restarted = loadService(); // fresh in-memory cache, same AsyncStorage
      const cells = await restarted.listCells();
      expect(cells).toHaveLength(20); // 20 + 1 created - 1 deleted
      expect(cells.some((c) => c.batteryBarcode === 'PERSIST-1')).toBe(true);
      expect((await restarted.getCell('dummy-002')).cellWeightG).toBe(1234.5);
      await expect(restarted.getCell('dummy-003')).rejects.toMatchObject({ code: 'NOT_FOUND' });

      const next = await restarted.registerScan('PERSIST-2', 'scan');
      expect(next.status === 'registered' && next.cell.serialNumber).toBe(22);
    });
  });

  describe('applyCellFilters', () => {
    it('filters by manufacturer, "none", and status, and returns the same list when nothing is selected', async () => {
      const cells = await svc.listCells();
      expect(svc.applyCellFilters(cells, { manufacturer: null, status: null })).toBe(cells);

      const eve = svc.applyCellFilters(cells, { manufacturer: 'EVE 230', status: null });
      expect(eve.length).toBeGreaterThan(0);
      expect(eve.every((c) => c.manufacturer === 'EVE 230')).toBe(true);

      const none = svc.applyCellFilters(cells, { manufacturer: 'none', status: null });
      expect(none.length).toBeGreaterThan(0);
      expect(none.every((c) => c.manufacturer === null)).toBe(true);

      const damaged = svc.applyCellFilters(cells, { manufacturer: null, status: 'Damaged' });
      expect(damaged.length).toBeGreaterThan(0);
      expect(damaged.every((c) => c.visualInspectionStatus === 'Damaged')).toBe(true);

      const both = svc.applyCellFilters(cells, { manufacturer: 'EVE 230', status: 'Good' });
      expect(both.every((c) => c.manufacturer === 'EVE 230' && c.visualInspectionStatus === 'Good')).toBe(true);
    });
  });
});
