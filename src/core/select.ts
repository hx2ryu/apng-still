import type { DecodedFrame } from "./frames.js";
import { type FrameMetrics, computeAllFrameMetrics, normalizeAlphaThreshold } from "./metrics.js";

export type FrameSelect =
  | "auto"
  | "first"
  | "last"
  | "max-delay"
  | "middle-time"
  | "max-coverage"
  | "max-entropy"
  | `index:${number}`;

export interface SelectFrameOptions {
  alphaThreshold?: number;
  metrics?: readonly FrameMetrics[];
}

export function selectFrameIndex(
  frames: readonly DecodedFrame[],
  strategy: FrameSelect = "auto",
  options: SelectFrameOptions = {},
): number {
  if (frames.length === 0) {
    throw new Error("Cannot select a frame from an empty frame list");
  }

  const alphaThreshold = normalizeAlphaThreshold(options.alphaThreshold);
  const metrics = options.metrics ?? computeAllFrameMetrics(frames, { alphaThreshold });

  if (metrics.length !== frames.length) {
    throw new Error("metrics length must match frames length");
  }

  if (isExplicitIndexStrategy(strategy)) {
    return resolveExplicitIndex(frames.length, strategy);
  }

  switch (strategy) {
    case "auto":
      return delaysAreUniform(frames)
        ? selectFrameIndex(frames, "max-coverage", { alphaThreshold, metrics })
        : selectFrameIndex(frames, "max-delay", { alphaThreshold, metrics });
    case "first":
      return 0;
    case "last":
      return frames.length - 1;
    case "max-delay":
      return selectMaxDelay(frames, metrics);
    case "middle-time":
      return selectMiddleTime(frames);
    case "max-coverage":
      return selectMaxMetric(metrics, "coverage");
    case "max-entropy":
      return selectMaxMetric(metrics, "entropy");
  }
}

function isExplicitIndexStrategy(strategy: FrameSelect): strategy is `index:${number}` {
  return strategy.startsWith("index:");
}

function delaysAreUniform(frames: readonly DecodedFrame[]): boolean {
  const firstDelay = frames[0]!.delayMs;
  return frames.every((frame) => frame.delayMs === firstDelay);
}

function resolveExplicitIndex(frameCount: number, strategy: `index:${number}`): number {
  const rawIndex = Number.parseInt(strategy.slice("index:".length), 10);
  if (!Number.isInteger(rawIndex)) {
    throw new Error(`Invalid frame index selector: ${strategy}`);
  }

  const resolvedIndex = rawIndex < 0 ? frameCount + rawIndex : rawIndex;
  if (resolvedIndex < 0 || resolvedIndex >= frameCount) {
    throw new Error(`Frame index ${rawIndex} is out of range for ${frameCount} frame(s)`);
  }

  return resolvedIndex;
}

function selectMaxDelay(frames: readonly DecodedFrame[], metrics: readonly FrameMetrics[]): number {
  let selectedIndex = 0;

  for (let index = 1; index < frames.length; index += 1) {
    const current = frames[index]!;
    const selected = frames[selectedIndex]!;
    const currentMetrics = metrics[index]!;
    const selectedMetrics = metrics[selectedIndex]!;

    if (
      current.delayMs > selected.delayMs ||
      (current.delayMs === selected.delayMs &&
        currentMetrics.coverage > selectedMetrics.coverage) ||
      (current.delayMs === selected.delayMs &&
        currentMetrics.coverage === selectedMetrics.coverage &&
        index > selectedIndex)
    ) {
      selectedIndex = index;
    }
  }

  return selectedIndex;
}

function selectMiddleTime(frames: readonly DecodedFrame[]): number {
  const totalDuration = frames.reduce((total, frame) => total + frame.delayMs, 0);

  if (totalDuration <= 0) {
    return 0;
  }

  const target = totalDuration / 2;
  let elapsed = 0;

  for (const frame of frames) {
    const start = elapsed;
    const end = elapsed + frame.delayMs;

    if (target >= start && target < end) {
      return frame.index;
    }

    elapsed = end;
  }

  let nearestIndex = 0;
  let nearestDistance = Number.POSITIVE_INFINITY;
  elapsed = 0;

  for (const frame of frames) {
    const distance = Math.abs(target - elapsed);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = frame.index;
    }
    elapsed += frame.delayMs;
  }

  return nearestIndex;
}

function selectMaxMetric(metrics: readonly FrameMetrics[], metric: keyof FrameMetrics): number {
  let selectedIndex = 0;

  for (let index = 1; index < metrics.length; index += 1) {
    if (metrics[index]![metric] > metrics[selectedIndex]![metric]) {
      selectedIndex = index;
    }
  }

  return selectedIndex;
}
