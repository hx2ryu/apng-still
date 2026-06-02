import type { DecodedFrame } from "./frames.js";

export interface FrameMetrics {
  coverage: number;
  entropy: number;
}

export interface MetricOptions {
  alphaThreshold?: number;
}

export function normalizeAlphaThreshold(alphaThreshold = 16): number {
  if (!Number.isInteger(alphaThreshold) || alphaThreshold < 0 || alphaThreshold > 255) {
    throw new Error("alphaThreshold must be an integer between 0 and 255");
  }

  return alphaThreshold;
}

export function computeCoverage(frame: DecodedFrame, options: MetricOptions = {}): number {
  const threshold = normalizeAlphaThreshold(options.alphaThreshold);
  const totalPixels = frame.width * frame.height;
  let visiblePixels = 0;

  for (let offset = 3; offset < frame.rgba.length; offset += 4) {
    if (frame.rgba[offset]! > threshold) {
      visiblePixels += 1;
    }
  }

  return totalPixels === 0 ? 0 : visiblePixels / totalPixels;
}

export function computeEntropy(frame: DecodedFrame, options: MetricOptions = {}): number {
  const threshold = normalizeAlphaThreshold(options.alphaThreshold);
  const histogram = new Uint32Array(256);
  let visiblePixels = 0;

  for (let offset = 0; offset < frame.rgba.length; offset += 4) {
    const alpha = frame.rgba[offset + 3]!;
    if (alpha <= threshold) {
      continue;
    }

    const red = frame.rgba[offset]!;
    const green = frame.rgba[offset + 1]!;
    const blue = frame.rgba[offset + 2]!;
    const luma = Math.round(0.299 * red + 0.587 * green + 0.114 * blue);
    histogram[luma] += 1;
    visiblePixels += 1;
  }

  if (visiblePixels === 0) {
    return 0;
  }

  let entropy = 0;
  for (const count of histogram) {
    if (count === 0) {
      continue;
    }

    const probability = count / visiblePixels;
    entropy -= probability * Math.log2(probability);
  }

  return entropy;
}

export function computeFrameMetrics(
  frame: DecodedFrame,
  options: MetricOptions = {},
): FrameMetrics {
  return {
    coverage: computeCoverage(frame, options),
    entropy: computeEntropy(frame, options),
  };
}

export function computeAllFrameMetrics(
  frames: readonly DecodedFrame[],
  options: MetricOptions = {},
): FrameMetrics[] {
  return frames.map((frame) => computeFrameMetrics(frame, options));
}
