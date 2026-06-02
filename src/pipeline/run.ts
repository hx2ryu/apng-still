import { minimatch } from "minimatch";
import pLimit from "p-limit";
import { type PngClassification, classifyPng, classifyPngPrefix } from "../core/classify.js";
import { type FlattenStrategy, flatten } from "../core/flatten.js";
import type { FrameSelect } from "../core/select.js";
import type { ObjectRef, StorageBackend } from "../storage/port.js";
import { buildOutputKey, joinDestinationKey, makeRelativeKey } from "./naming.js";
import { type ObjectReport, type RunReport, buildRunReport } from "./report.js";
import { withRetries } from "./retry.js";

export interface Logger {
  info(message: string, details?: Record<string, unknown>): void;
  debug(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
}

export interface RunPipelineOptions {
  sourceBackend: StorageBackend;
  destBackend: StorageBackend;
  source: ObjectRef;
  dest: ObjectRef;
  sourceKeyStyle?: "object" | "path";
  destKeyStyle?: "object" | "path";
  sourceKind?: "file" | "prefix";
  strategy?: FlattenStrategy;
  frameSelect?: FrameSelect;
  alphaThreshold?: number;
  concurrency?: number;
  classifyMode?: "range" | "full";
  rangeBytes?: number;
  include?: string[];
  exclude?: string[];
  overwrite?: "skip" | "overwrite";
  annotateFrame?: boolean;
  nameTemplate?: string;
  maxRetries?: number;
  dryRun?: boolean;
  logger?: Logger;
}

interface ClassifiedObject {
  classification: PngClassification | "non-png";
  body?: Uint8Array;
}

export async function runPipeline(options: RunPipelineOptions): Promise<RunReport> {
  const startedAt = new Date();
  const reports: ObjectReport[] = [];
  const concurrency = Math.max(1, options.concurrency ?? 16);
  const limit = pLimit(concurrency);
  const tasks: Array<Promise<void>> = [];

  options.logger?.info("Listing source objects", { source: options.source.key });

  for await (const listedObject of options.sourceBackend.list(options.source)) {
    const relativeKey = makeRelativeKey(
      options.source.key,
      listedObject.key,
      options.sourceKeyStyle ?? "object",
      options.sourceKind ?? "prefix",
    );

    if (!matchesGlobs(relativeKey, options.include, options.exclude)) {
      continue;
    }

    tasks.push(
      limit(async () => {
        const report = await processObject(
          options,
          listedObject.key,
          relativeKey,
          listedObject.size,
        );
        reports.push(report);
      }),
    );
  }

  await Promise.all(tasks);
  const report = buildRunReport(startedAt, reports);

  options.logger?.info("Finished conversion run", { ...report.summary });
  return report;
}

async function processObject(
  options: RunPipelineOptions,
  sourceKey: string,
  relativeKey: string,
  size: number,
): Promise<ObjectReport> {
  const sourceRef = { ...options.source, key: sourceKey };
  const strategy = options.strategy ?? "strip";
  const maxRetries = options.maxRetries ?? 5;

  try {
    const classified = await classifyObject(options, sourceRef);
    options.logger?.debug("Classified object", {
      sourceKey,
      classified: classified.classification,
    });

    if (classified.classification !== "apng") {
      return {
        sourceKey,
        classified: classified.classification,
        action: "skipped",
        strategy,
        bytesIn: size,
      };
    }

    if (options.dryRun) {
      const plannedOutputKey = buildOutputKey({
        relativeKey,
        strategy,
        annotateFrame: options.annotateFrame,
        nameTemplate: options.nameTemplate,
      });
      const plannedDestKey = joinDestinationKey(
        options.dest.key,
        plannedOutputKey,
        options.destKeyStyle ?? "object",
      );

      return {
        sourceKey,
        classified: "apng",
        action: "planned",
        strategy,
        destKey: plannedDestKey,
        bytesIn: size,
      };
    }

    const precomputedOutputKey = canNameBeforeFlatten(strategy, options)
      ? buildOutputKey({
          relativeKey,
          strategy,
          annotateFrame: options.annotateFrame,
          nameTemplate: options.nameTemplate,
        })
      : undefined;

    if (precomputedOutputKey && options.overwrite !== "overwrite") {
      const precomputedDestKey = joinDestinationKey(
        options.dest.key,
        precomputedOutputKey,
        options.destKeyStyle ?? "object",
      );
      const exists = await withRetries(
        () => options.destBackend.exists({ ...options.dest, key: precomputedDestKey }),
        { maxRetries },
      );

      if (exists) {
        return {
          sourceKey,
          classified: "apng",
          action: "skipped",
          strategy,
          destKey: precomputedDestKey,
          bytesIn: size,
        };
      }
    }

    const input =
      classified.body ??
      (await withRetries(() => options.sourceBackend.get(sourceRef), {
        maxRetries,
      }));
    const result = await flatten(input, {
      strategy,
      frameSelect: options.frameSelect,
      alphaThreshold: options.alphaThreshold,
    });
    const outputKey = buildOutputKey({
      relativeKey,
      strategy,
      frameIndex: result.frameIndex,
      annotateFrame: options.annotateFrame,
      nameTemplate: options.nameTemplate,
    });
    const destKey = joinDestinationKey(
      options.dest.key,
      outputKey,
      options.destKeyStyle ?? "object",
    );
    const destRef = { ...options.dest, key: destKey };

    if (!precomputedOutputKey && options.overwrite !== "overwrite") {
      const exists = await withRetries(() => options.destBackend.exists(destRef), { maxRetries });

      if (exists) {
        return {
          sourceKey,
          classified: "apng",
          action: "skipped",
          strategy,
          frameIndex: result.frameIndex,
          destKey,
          bytesIn: size,
        };
      }
    }

    const sourceHead = options.sourceBackend.head
      ? await withRetries(() => options.sourceBackend.head!(sourceRef), { maxRetries })
      : undefined;

    await withRetries(
      () =>
        options.destBackend.put(destRef, result.output, {
          contentType: "image/png",
          cacheControl: sourceHead?.cacheControl,
        }),
      { maxRetries },
    );

    return {
      sourceKey,
      classified: "apng",
      action: "converted",
      strategy,
      frameIndex: result.frameIndex,
      destKey,
      bytesIn: result.bytesIn,
      bytesOut: result.bytesOut,
    };
  } catch (error) {
    return {
      sourceKey,
      classified: "unknown",
      action: "failed",
      strategy,
      bytesIn: size,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function classifyObject(
  options: RunPipelineOptions,
  ref: ObjectRef,
): Promise<ClassifiedObject> {
  const classifyMode = options.classifyMode ?? "range";
  const maxRetries = options.maxRetries ?? 5;

  try {
    if (classifyMode === "full") {
      const body = await withRetries(() => options.sourceBackend.get(ref), { maxRetries });
      return {
        classification: classifyPng(body),
        body,
      };
    }

    const rangeBytes = options.rangeBytes ?? 64 * 1024;
    const prefix = await withRetries(() => options.sourceBackend.getRange(ref, 0, rangeBytes - 1), {
      maxRetries,
    });
    const rangeClassification = classifyPngPrefix(prefix);

    if (rangeClassification !== "inconclusive") {
      return {
        classification: rangeClassification,
      };
    }

    const body = await withRetries(() => options.sourceBackend.get(ref), { maxRetries });
    return {
      classification: classifyPng(body),
      body,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "Not a PNG") {
      return { classification: "non-png" };
    }

    throw error;
  }
}

function canNameBeforeFlatten(strategy: FlattenStrategy, options: RunPipelineOptions): boolean {
  if (strategy === "strip") {
    return true;
  }

  const template = options.nameTemplate ?? "{dir}{name}{frameSuffix}.png";
  const usesFrameToken = template.includes("{frame}") || template.includes("{frameSuffix}");
  const annotateFrame = options.annotateFrame !== false;

  return !usesFrameToken && !annotateFrame;
}

function matchesGlobs(relativeKey: string, include?: string[], exclude?: string[]): boolean {
  if (
    include &&
    include.length > 0 &&
    !include.some((pattern) => minimatch(relativeKey, pattern))
  ) {
    return false;
  }

  if (exclude?.some((pattern) => minimatch(relativeKey, pattern))) {
    return false;
  }

  return true;
}
