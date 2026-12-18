export interface MeasurementRecord {
  id: string;
  timestamp: string;
  experimentId: string;
  trialId: string;
  rawDistanceCm: number;
  filteredDistanceCm: number;
  referenceHeightCm: number | null;
  estimatedHeightCm: number;
  estimatedVolumeMl: number;
  measurementErrorCm: number | null;
  dataSource: "hardware" | "simulation";
  referenceSource?: "measured" | "simulation-setpoint";
  calibrationVersion: string;
}

const RECORDS_KEY = "smart-aqua-measurement-history";
const CALIBRATIONS_KEY = "smart-aqua-calibrations";

export function readRecords(): MeasurementRecord[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(RECORDS_KEY) || "[]"); } catch { return []; }
}

export function writeRecords(records: MeasurementRecord[]) {
  if (typeof window !== "undefined") localStorage.setItem(RECORDS_KEY, JSON.stringify(records.slice(-5000)));
}

export function readCalibrations<T = unknown>(): T[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(CALIBRATIONS_KEY) || "[]"); } catch { return []; }
}

export function writeCalibrations<T>(calibrations: T[]) {
  if (typeof window !== "undefined") localStorage.setItem(CALIBRATIONS_KEY, JSON.stringify(calibrations));
}
