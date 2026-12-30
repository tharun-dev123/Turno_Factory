import { DEFAULT_VISUAL_STATUS, type CellRecord, type Manufacturer, type VisualInspectionStatus } from '@/models/cell';

/**
 * Turns one row of `GET /api/suppliers` (an Incoming Cells row joined with its pallet and, once tested, its test
 * values) into the app's `CellRecord`. The backend identifies a cell by its supplier serial (the barcode); a
 * batch in the app is a pallet.
 */

export interface SupplierRow {
  supplier?: unknown;
  received_date?: unknown;
  pallet_id?: unknown;
  supplier_serial?: unknown;
  cell_no?: unknown;
  maker_capacity_ah?: unknown;
  maker_voltage_v?: unknown;
  maker_acir_mohm?: unknown;
  maker_tested_at?: unknown;
  arrival_voltage_v?: unknown;
  arrival_acir_mohm?: unknown;
  weight_kg?: unknown;
  inspection_status?: unknown;
  inspection_note?: unknown;
  cell_id?: unknown;
  capacity_ah?: unknown;
  dcir_90_mohm?: unknown;
  dcir_50_mohm?: unknown;
  dcir_20_mohm?: unknown;
  test_date?: unknown;
  test_ended_at?: unknown;
  pack_id?: unknown;
  pack_label?: unknown;
}

/** The backend's make names and how the app shows them. Other makes show no manufacturer. */
const MAKE_TO_MANUFACTURER: Record<string, Manufacturer> = {
  GREATPOWER100: 'GREAT POWER 100',
  EVE230: 'EVE 230',
};

export function manufacturerForMake(make: string): Manufacturer | null {
  return MAKE_TO_MANUFACTURER[make.trim().toUpperCase()] ?? null;
}

/** Backend inspection status -> app status. Pending, Review, Accepted and Rejected map one to one; empty and anything unknown = Pending. */
export function mapInspectionStatus(value: unknown): VisualInspectionStatus {
  switch (typeof value === 'string' ? value.trim().toLowerCase() : '') {
    case 'accepted':
      return 'Accepted';
    case 'rejected':
      return 'Rejected';
    case 'review':
      return 'Review';
    case 'pending':
    default:
      return DEFAULT_VISUAL_STATUS;
  }
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** `2026-10-23` (an India date) -> ISO timestamp; falls back to `fallback` when the date is missing or invalid. */
function dayToIso(day: string, fallback: string): string {
  const time = Date.parse(`${day}T00:00:00+05:30`);
  return Number.isNaN(time) ? fallback : new Date(time).toISOString();
}

function isoOrEmpty(value: unknown): string {
  const raw = text(value);
  const time = raw === '' ? NaN : Date.parse(raw);
  return Number.isNaN(time) ? '' : new Date(time).toISOString();
}

/** Returns null for a row without a supplier serial (it cannot be identified). */
export function mapSupplierRow(row: SupplierRow, make: string): CellRecord | null {
  const serial = text(row.supplier_serial);
  if (serial === '') return null;

  const epoch = new Date(0).toISOString();
  const received = dayToIso(text(row.received_date), isoOrEmpty(row.maker_tested_at) || epoch);
  const tested = isoOrEmpty(row.test_ended_at);
  const updatedAt = tested > received ? tested : received;
  const cellNo = text(row.cell_no);
  const weightKg = num(row.weight_kg);
  const note = text(row.inspection_note);
  const pallet = text(row.pallet_id);

  return {
    id: serial,
    serialNumber: Number.parseInt(cellNo, 10) || 0,
    batteryBarcode: serial,
    batchId: pallet === '' ? null : pallet,
    rawPayload: null,
    validationMode: 'production',
    stationId: null,
    lineId: null,
    scannedAt: received,
    createdAt: received,
    updatedAt,
    syncStatus: 'synced',
    qcStatus: 'pending',
    version: 1,
    cellLocalNumber: cellNo === '' ? null : cellNo,
    cellWeightG: weightKg === null ? null : Math.round(weightKg * 1000),
    cellVoltageV: num(row.arrival_voltage_v),
    acirMohm: num(row.arrival_acir_mohm),
    dischargeCapacity05CAh: num(row.capacity_ah),
    dcir20Mohm: num(row.dcir_20_mohm),
    dcir50Mohm: num(row.dcir_50_mohm),
    dcir90Mohm: num(row.dcir_90_mohm),
    visualInspectionStatus: mapInspectionStatus(row.inspection_status),
    manufacturer: manufacturerForMake(make),
    remarks: note === '' ? null : note,
  };
}
