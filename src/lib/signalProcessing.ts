export function movingAverage(values: number[], windowSize: number) {
  const size = Math.max(1, Math.floor(windowSize));
  return values.map((_, index) => {
    const window = values.slice(Math.max(0, index - size + 1), index + 1);
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
}

export function medianFilter(values: number[], windowSize: number) {
  const size = Math.max(1, Math.floor(windowSize));
  return values.map((_, index) => {
    const window = values.slice(Math.max(0, index - size + 1), index + 1).sort((a, b) => a - b);
    const middle = Math.floor(window.length / 2);
    return window.length % 2 ? window[middle] : (window[middle - 1] + window[middle]) / 2;
  });
}

export function exponentialMovingAverage(values: number[], alpha: number) {
  if (!values.length) return [];
  const coefficient = Math.min(1, Math.max(0, alpha));
  return values.reduce<number[]>((result, value, index) => {
    result.push(index === 0 ? value : coefficient * value + (1 - coefficient) * result[index - 1]);
    return result;
  }, []);
}

export function sampleDeviation(values: number[]) {
  if (values.length < 2) return 0;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
}
