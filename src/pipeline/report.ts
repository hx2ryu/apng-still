import type { ImageClassification, OutputImageFormat } from "../core/classify.js";
import type { AppliedFlattenStrategy } from "../core/flatten.js";

export type ReportClassification = ImageClassification | "non-image" | "unknown";
export type ReportAction = "converted" | "planned" | "skipped" | "failed";

export interface ObjectReport {
  sourceKey: string;
  classified: ReportClassification;
  action: ReportAction;
  strategy?: AppliedFlattenStrategy;
  format?: OutputImageFormat;
  frameIndex?: number;
  destKey?: string;
  bytesIn: number;
  bytesOut?: number;
  error?: string;
}

export interface RunSummary {
  total: number;
  converted: number;
  planned: number;
  skipped: number;
  failed: number;
  apng: number;
  png: number;
  animatedWebp: number;
  webp: number;
  nonPng: number;
  nonImage: number;
  elapsedMs: number;
}

export interface RunReport {
  startedAt: string;
  finishedAt: string;
  summary: RunSummary;
  objects: ObjectReport[];
}

export function buildRunReport(startedAt: Date, objects: readonly ObjectReport[]): RunReport {
  const finishedAt = new Date();

  return {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    summary: {
      total: objects.length,
      converted: objects.filter((object) => object.action === "converted").length,
      planned: objects.filter((object) => object.action === "planned").length,
      skipped: objects.filter((object) => object.action === "skipped").length,
      failed: objects.filter((object) => object.action === "failed").length,
      apng: objects.filter((object) => object.classified === "apng").length,
      png: objects.filter((object) => object.classified === "png").length,
      animatedWebp: objects.filter((object) => object.classified === "animated-webp").length,
      webp: objects.filter((object) => object.classified === "webp").length,
      nonPng: objects.filter((object) => object.classified === "non-image").length,
      nonImage: objects.filter((object) => object.classified === "non-image").length,
      elapsedMs: finishedAt.getTime() - startedAt.getTime(),
    },
    objects: [...objects],
  };
}
