import { MAX_REMARKS_LENGTH, type CellRecord, type UpdateCellInput, type VisualInspectionStatus } from '@/models/cell';
import { FIELD_LABELS } from '@/utils/validators';

import { ValidationError } from '../errors';

/**
 * Turns an Edit Cell save into the body of `POST /api/app/v1/arrival` (CellOS ARRIVAL_API.md).
 *
 * The arrival API sets exactly these Incoming Cells values: arrival voltage, arrival ACIR, weight, inspection status
 * and inspection note. Everything else about a cell (cell no, test values, manufacturer, barcode) comes from
 * CellOS itself, so a change to it is refused here with a message on that field instead of being dropped silently.
 *
 * The limits below repeat the backend's (`arrivals.py`) so the operator sees the problem on the field before
 * anything is sent. The backend checks them again.
 */

export interface ArrivalBody {
  serial: string;
  cell_no: string;
  voltage_v: number;
  acir_mohm: number;
  weight_kg: number;
  status: 'Accepted' | 'Rejected' | 'Review';
  note: string;
  reason: string;
  request_id: string;
}

export interface ArrivalSaved {
  saved?: unknown;
  status?: unknown;
  measured_at?: unknown;
}

export const ARRIVAL_LIMITS = {
  voltageV: { min: 2.5, max: 3.65 },
  /** Above 0, up to this */
  acirMaxMohm: 1.0,
  /** Above 0, up to this (20 kg) */
  weightMaxG: 20_000,
  reasonMaxLength: 500,
} as const;

/**
 * Sent as the backend's `reason` when a save replaces arrival values already recorded (the backend requires one and
 * keeps it in its History). The app does not ask the operator for a reason.
 */
export const DEFAULT_CHANGE_REASON = 'Updated from the Turno Scan app';

/** Fields the arrival API cannot change. */
const FIXED_FIELDS = ['batteryBarcode', 'cellLocalNumber', 'dischargeCapacity05CAh', 'dcir20Mohm', 'dcir50Mohm', 'dcir90Mohm', 'manufacturer'] as const;

const FIXED_MESSAGE: Partial<Record<(typeof FIXED_FIELDS)[number], string>> = {
  batteryBarcode: 'The barcode cannot be changed from the app.',
  cellLocalNumber: 'The cell number is set in CellOS and cannot be changed from the app.',
};

/** True when the cell's arrival values were already recorded (the backend then needs a reason to replace them). */
export function arrivalRecorded(cell: CellRecord): boolean {
  return cell.cellVoltageV !== null || cell.acirMohm !== null || cell.cellWeightG !== null;
}

function pick<K extends keyof CellRecord>(cell: CellRecord, input: UpdateCellInput, key: K): CellRecord[K] {
  return key in input ? ((input as Partial<CellRecord>)[key] as CellRecord[K]) : cell[key];
}

export function toArrivalBody(cell: CellRecord, input: UpdateCellInput, requestId: string): ArrivalBody {
  const errors: Record<string, string> = {};

  for (const key of FIXED_FIELDS) {
    if (key in input && (input as Partial<CellRecord>)[key] !== cell[key]) {
      errors[key] = FIXED_MESSAGE[key] ?? `${FIELD_LABELS[key as keyof typeof FIELD_LABELS]} comes from the cell test and cannot be changed from the app.`;
    }
  }

  const voltage = pick(cell, input, 'cellVoltageV');
  const acir = pick(cell, input, 'acirMohm');
  const weightG = pick(cell, input, 'cellWeightG');
  const status: VisualInspectionStatus = pick(cell, input, 'visualInspectionStatus');
  const note = pick(cell, input, 'remarks') ?? '';
  const given = (input.changeReason ?? '').trim();
  const reason = given !== '' ? given : arrivalRecorded(cell) ? DEFAULT_CHANGE_REASON : '';
  const { voltageV, acirMaxMohm, weightMaxG, reasonMaxLength } = ARRIVAL_LIMITS;

  if (voltage === null) errors.cellVoltageV = 'Enter the cell voltage to save the arrival.';
  else if (voltage < voltageV.min || voltage > voltageV.max) errors.cellVoltageV = `Voltage must be from ${voltageV.min} to ${voltageV.max} V. Measure the cell again.`;

  if (acir === null) errors.acirMohm = 'Enter the ACIR to save the arrival.';
  else if (acir <= 0 || acir > acirMaxMohm) errors.acirMohm = `ACIR must be above 0 and up to ${acirMaxMohm} mΩ. Measure the cell again.`;

  if (weightG === null) errors.cellWeightG = 'Enter the cell weight to save the arrival.';
  else if (weightG <= 0 || weightG > weightMaxG) errors.cellWeightG = `Weight must be above 0 and up to ${weightMaxG / 1000} kg. Weigh the cell again.`;

  if (status === 'Pending') errors.visualInspectionStatus = 'Choose Accepted, Rejected or Review to save the arrival.';
  if (note.length > MAX_REMARKS_LENGTH) errors.remarks = `Remarks must be at most ${MAX_REMARKS_LENGTH} characters.`;

  if (reason.length > reasonMaxLength) errors.changeReason = `The reason must be at most ${reasonMaxLength} characters.`;

  if (!cell.cellLocalNumber) {
    throw new ValidationError('This cell has no cell number yet, so its arrival cannot be saved. Ask the owner.');
  }
  if (Object.keys(errors).length > 0 || voltage === null || acir === null || weightG === null || status === 'Pending') {
    throw new ValidationError('Please correct the highlighted fields.', errors);
  }

  return {
    serial: cell.batteryBarcode,
    cell_no: cell.cellLocalNumber,
    voltage_v: voltage,
    acir_mohm: acir,
    // The app keeps weight in grams; the backend takes kilograms. Rounded to the gram so 1980 g is 1.98, not 1.9800000000000002.
    weight_kg: Math.round(weightG) / 1000,
    status,
    note,
    reason,
    request_id: requestId,
  };
}

/** The cell as it is after a successful save (the API answers with a summary, not the full row). */
export function applyArrival(cell: CellRecord, body: ArrivalBody, saved: ArrivalSaved): CellRecord {
  const measuredAt = typeof saved.measured_at === 'string' ? Date.parse(saved.measured_at) : NaN;
  return {
    ...cell,
    cellVoltageV: body.voltage_v,
    acirMohm: body.acir_mohm,
    cellWeightG: Math.round(body.weight_kg * 1000),
    visualInspectionStatus: body.status,
    remarks: body.note === '' ? null : body.note,
    updatedAt: Number.isNaN(measuredAt) ? new Date().toISOString() : new Date(measuredAt).toISOString(),
  };
}
