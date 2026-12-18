import { describe, expect, it } from "vitest";
import { calculateGlass, DEFAULT_GLASS_SETTINGS } from "./calculations";
import { accuracyMetrics, linearRegression, percentageError } from "./statistics";
import { exponentialMovingAverage, medianFilter, movingAverage } from "./signalProcessing";

describe("glass calculation engine", () => {
  it("returns 0 percent at the empty distance", () => {
    expect(calculateGlass(15, DEFAULT_GLASS_SETTINGS).percentage).toBe(0);
  });

  it("returns 100 percent at the full distance", () => {
    expect(calculateGlass(4.5, DEFAULT_GLASS_SETTINGS).percentage).toBeCloseTo(100);
  });

  it("rejects an impossible sensor distance", () => {
    expect(calculateGlass(40, DEFAULT_GLASS_SETTINGS).valid).toBe(false);
  });
});

describe("research statistics", () => {
  it("calculates MAE and RMSE exactly", () => {
    const metrics = accuracyMetrics([{ reference: 10, sensor: 9 }, { reference: 10, sensor: 11 }]);
    expect(metrics.mae).toBe(1);
    expect(metrics.rmse).toBe(1);
  });

  it("allows negative R squared when predictions are worse than the mean baseline", () => {
    const metrics = accuracyMetrics([
      { reference: 0, sensor: 10 },
      { reference: 1, sensor: 10 },
    ]);
    expect(metrics.rSquared).toBeLessThan(0);
  });

  describe("signal processing", () => {
    it("calculates trailing moving average and median", () => {
      expect(movingAverage([1, 3, 5], 2)).toEqual([1, 2, 4]);
      expect(medianFilter([1, 9, 3], 3)).toEqual([1, 5, 3]);
    });

    it("calculates exponential moving average", () => {
      expect(exponentialMovingAverage([2, 6, 10], 0.5)).toEqual([2, 4, 7]);
    });
  });

  it("does not calculate percentage error at zero reference", () => {
    expect(percentageError(0, 2)).toBeNull();
  });

  it("calculates a linear calibration equation", () => {
    const regression = linearRegression([{ reference: 0, sensor: 1 }, { reference: 10, sensor: 11 }]);
    expect(regression.slope).toBeCloseTo(1);
    expect(regression.intercept).toBeCloseTo(1);
  });
});
