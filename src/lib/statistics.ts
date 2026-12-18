export interface PairedMeasurement {
  reference: number;
  sensor: number;
}

export const mean = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

export function standardDeviation(values: number[]) {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
}

export function accuracyMetrics(pairs: PairedMeasurement[]) {
  if (!pairs.length) {
    return { mae: 0, rmse: 0, mbe: 0, maxAbsoluteError: 0, minAbsoluteError: 0, rSquared: null as number | null, standardDeviation: 0, coefficientOfVariation: 0 };
  }
  const errors = pairs.map((pair) => pair.sensor - pair.reference);
  const absoluteErrors = pairs.map((pair) => Math.abs(pair.sensor - pair.reference));
  const squaredErrors = errors.map((error) => error ** 2);
  const referenceMean = mean(pairs.map((pair) => pair.reference));
  const totalVariation = pairs.reduce((sum, pair) => sum + (pair.reference - referenceMean) ** 2, 0);
  const residualVariation = pairs.reduce((sum, pair) => sum + (pair.sensor - pair.reference) ** 2, 0);
  const sensorValues = pairs.map((pair) => pair.sensor);
  const sensorMean = mean(sensorValues);
  const cv = sensorMean !== 0 ? (standardDeviation(sensorValues) / Math.abs(sensorMean)) * 100 : 0;
  return {
    mae: mean(absoluteErrors),
    rmse: Math.sqrt(mean(squaredErrors)),
    mbe: mean(errors),
    maxAbsoluteError: Math.max(...absoluteErrors),
    minAbsoluteError: Math.min(...absoluteErrors),
    rSquared: totalVariation > 0 ? 1 - residualVariation / totalVariation : null,
    standardDeviation: standardDeviation(errors),
    coefficientOfVariation: cv,
  };
}

export function linearRegression(pairs: PairedMeasurement[]) {
  if (pairs.length < 2) return { slope: 0, intercept: 0 };
  const xMean = mean(pairs.map((pair) => pair.reference));
  const yMean = mean(pairs.map((pair) => pair.sensor));
  const denominator = pairs.reduce((sum, pair) => sum + (pair.reference - xMean) ** 2, 0);
  if (denominator === 0) return { slope: 0, intercept: yMean };
  const slope = pairs.reduce((sum, pair) => sum + (pair.reference - xMean) * (pair.sensor - yMean), 0) / denominator;
  return { slope, intercept: yMean - slope * xMean };
}

export function percentageError(reference: number, sensor: number) {
  return reference === 0 ? null : (Math.abs(sensor - reference) / Math.abs(reference)) * 100;
}

export function confidenceInterval95(values: number[]) {
  if (!values.length) return { lower: 0, upper: 0 };
  const average = mean(values);
  if (values.length < 2) return { lower: average, upper: average };
  const halfWidth = 1.96 * standardDeviation(values) / Math.sqrt(values.length);
  return { lower: average - halfWidth, upper: average + halfWidth };
}
