export interface GlassSettings {
  internalHeightCm: number;
  internalDiameterCm: number;
  emptyDistanceCm: number;
  fullDistanceCm: number;
  sensorOffsetCm: number;
  usableVolumeMl: number;
  lowThreshold: number;
  highThreshold: number;
  fullThreshold: number;
  baudRate: number;
  samplingIntervalMs: number;
}

export const DEFAULT_GLASS_SETTINGS: GlassSettings = {
  internalHeightCm: 15,
  internalDiameterCm: 10,
  emptyDistanceCm: 15,
  fullDistanceCm: 4.5,
  sensorOffsetCm: 0,
  usableVolumeMl: Math.PI * 5 * 5 * (15 - 4.5),
  lowThreshold: 20,
  highThreshold: 80,
  fullThreshold: 95,
  baudRate: 9600,
  samplingIntervalMs: 1000,
};

export function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function calculateGlass(distanceCm: number, settings: GlassSettings) {
  const validDistance =
    Number.isFinite(distanceCm) &&
    distanceCm >= settings.fullDistanceCm &&
    distanceCm <= settings.emptyDistanceCm;

  if (!validDistance) {
    return {
      valid: false,
      distanceCm,
      waterHeightCm: 0,
      percentage: 0,
      volumeMl: 0,
      remainingMl: settings.usableVolumeMl,
    };
  }

  const measuredWaterHeight = clamp(
    settings.emptyDistanceCm - distanceCm - settings.sensorOffsetCm,
    0,
    settings.internalHeightCm,
  );
  const calibrationSpan = settings.emptyDistanceCm - settings.fullDistanceCm;
  const percentage =
    calibrationSpan > 0
      ? clamp(((settings.emptyDistanceCm - distanceCm) / calibrationSpan) * 100, 0, 100)
      : 0;
  const radiusCm = settings.internalDiameterCm / 2;
  const cylindricalVolumeMl = Math.PI * radiusCm * radiusCm * measuredWaterHeight;
  const volumeMl = clamp(
    settings.usableVolumeMl > 0
      ? (percentage / 100) * settings.usableVolumeMl
      : cylindricalVolumeMl,
    0,
    settings.usableVolumeMl,
  );

  return {
    valid: true,
    distanceCm,
    waterHeightCm: measuredWaterHeight,
    percentage,
    volumeMl,
    remainingMl: clamp(settings.usableVolumeMl - volumeMl, 0, settings.usableVolumeMl),
  };
}

export function waterStatus(percentage: number, settings: GlassSettings) {
  if (percentage >= settings.fullThreshold) return { label: "Near Full", severity: "orange" };
  if (percentage > settings.highThreshold) return { label: "High Water", severity: "amber" };
  if (percentage < settings.lowThreshold) return { label: "Low Water", severity: "red" };
  return { label: "Normal", severity: "green" };
}
