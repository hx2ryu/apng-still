#!/usr/bin/env node
import { stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command, InvalidArgumentError } from "commander";
import { classifyImage, isAnimatedClassification } from "../core/classify.js";
import { decodeFrames } from "../core/frames.js";
import { computeAllFrameMetrics } from "../core/metrics.js";
import { type FrameSelect, selectFrameIndex } from "../core/select.js";
import type { Logger, RunPipelineOptions } from "../pipeline/run.js";
import { runPipeline } from "../pipeline/run.js";
import { FileSystemBackend } from "../storage/fs.js";
import type { ObjectRef, StorageBackend } from "../storage/port.js";
import { S3Backend } from "../storage/s3.js";

interface ParsedLocation {
  scheme: "s3" | "file";
  backend: StorageBackend;
  ref: ObjectRef;
  keyStyle: "object" | "path";
}

interface SourceLocation extends ParsedLocation {
  sourceKind: "file" | "prefix";
}

const program = new Command();

program
  .name("anim-still")
  .description(
    "Convert animated PNG/WebP images into static images from local files or S3 object storage.",
  )
  .version("0.1.0");

program
  .command("convert", { isDefault: true })
  .description("Batch-convert a source prefix or local path to a destination prefix or directory.")
  .requiredOption("--source <uri>", "source local path, file:// URI, or s3://bucket/prefix")
  .requiredOption("--dest <uri>", "destination local path, file:// URI, or s3://bucket/prefix")
  .option("--strategy <auto|strip|frame>", "conversion strategy", parseStrategy, "auto")
  .option(
    "--frame-select <selector>",
    "frame selector for --strategy frame",
    parseFrameSelect,
    "auto",
  )
  .option("--alpha-threshold <int>", "coverage alpha threshold", parseInteger, 16)
  .option("--concurrency <int>", "bounded concurrency", parsePositiveInteger, 16)
  .option("--classify-mode <range|full>", "classification mode", parseClassifyMode, "range")
  .option("--include <glob>", "include glob, repeatable", collect, [])
  .option("--exclude <glob>", "exclude glob, repeatable", collect, [])
  .option("--overwrite <skip|overwrite>", "destination overwrite behavior", parseOverwrite, "skip")
  .option("--annotate-frame", "append .f<idx> to output names in frame mode", true)
  .option("--no-annotate-frame", "disable frame suffix annotation")
  .option("--name-template <tpl>", "output key template")
  .option("--max-retries <int>", "maximum retries for transient storage failures", parseInteger, 5)
  .option("--report <path>", "write a JSON run report")
  .option("--dry-run", "plan only; perform no writes", false)
  .option("--log-level <silent|info|debug>", "logging level", parseLogLevel, "info")
  .action(async (options) => {
    const source = await parseSourceLocation(options.source);
    const dest = parseLocation(options.dest);

    assertDifferentKeySpace(source, dest);

    const logger = createLogger(options.logLevel);
    const runOptions: RunPipelineOptions = {
      sourceBackend: source.backend,
      destBackend: dest.backend,
      source: source.ref,
      dest: dest.ref,
      sourceKeyStyle: source.keyStyle,
      destKeyStyle: dest.keyStyle,
      sourceKind: source.sourceKind,
      strategy: options.strategy,
      frameSelect: options.frameSelect,
      alphaThreshold: options.alphaThreshold,
      concurrency: options.concurrency,
      classifyMode: source.scheme === "file" ? "full" : options.classifyMode,
      include: options.include,
      exclude: options.exclude,
      overwrite: options.overwrite,
      annotateFrame: options.annotateFrame,
      nameTemplate: options.nameTemplate,
      maxRetries: options.maxRetries,
      dryRun: options.dryRun,
      logger,
    };
    const report = await runPipeline(runOptions);

    if (options.report) {
      await writeFile(path.resolve(options.report), `${JSON.stringify(report, null, 2)}\n`);
    }
  });

program
  .command("inspect")
  .description("Inspect one PNG/WebP and print frame metrics and selector outcomes.")
  .argument("<uri>", "local path, file:// URI, or s3://bucket/key")
  .option("--alpha-threshold <int>", "coverage alpha threshold", parseInteger, 16)
  .action(async (uri, options) => {
    const location = parseLocation(uri);
    const input = await location.backend.get(location.ref);
    const classification = classifyImage(input);

    if (!isAnimatedClassification(classification)) {
      console.log(`classification: ${classification}`);
      console.log("frames: 1");
      return;
    }

    const frames = await decodeFrames(input, classification);
    const metrics = computeAllFrameMetrics(frames, {
      alphaThreshold: options.alphaThreshold,
    });
    const totalDuration = frames.reduce((total, frame) => total + frame.delayMs, 0);

    console.log(`classification: ${classification}`);
    console.log(`dimensions: ${frames[0]!.width}x${frames[0]!.height}`);
    console.log(`frames: ${frames.length}`);
    console.log(`totalDurationMs: ${totalDuration}`);
    console.log("perFrame:");

    for (const frame of frames) {
      const frameMetrics = metrics[frame.index]!;
      console.log(
        `  ${frame.index}: delayMs=${frame.delayMs} coverage=${frameMetrics.coverage.toFixed(
          4,
        )} entropy=${frameMetrics.entropy.toFixed(4)}`,
      );
    }

    const selectors: FrameSelect[] = [
      "auto",
      "first",
      "last",
      "max-delay",
      "middle-time",
      "max-coverage",
      "max-entropy",
      "index:0",
      "index:-1",
    ];

    console.log("selected:");
    for (const selector of selectors) {
      console.log(
        `  ${selector}: ${selectFrameIndex(frames, selector, {
          alphaThreshold: options.alphaThreshold,
          metrics,
        })}`,
      );
    }
  });

await program.parseAsync(withDefaultCommand(process.argv));

function withDefaultCommand(argv: string[]): string[] {
  const [, , firstArg] = argv;
  const rootFlags = new Set(["--help", "-h", "--version", "-V"]);

  if (!firstArg || firstArg === "convert" || firstArg === "inspect" || rootFlags.has(firstArg)) {
    return argv;
  }

  if (firstArg.startsWith("-")) {
    return [argv[0]!, argv[1]!, "convert", ...argv.slice(2)];
  }

  return argv;
}

async function parseSourceLocation(value: string): Promise<SourceLocation> {
  const parsed = parseLocation(value);

  if (parsed.scheme === "s3") {
    return {
      ...parsed,
      sourceKind: "prefix",
    };
  }

  const stats = await stat(parsed.ref.key);
  return {
    ...parsed,
    sourceKind: stats.isFile() ? "file" : "prefix",
  };
}

function parseLocation(value: string): ParsedLocation {
  if (value.startsWith("s3://")) {
    const url = new URL(value);
    const key = url.pathname.replace(/^\/+/, "");

    return {
      scheme: "s3",
      backend: new S3Backend(),
      ref: {
        bucket: url.hostname,
        key,
      },
      keyStyle: "object",
    };
  }

  const localPath = value.startsWith("file://") ? fileURLToPath(value) : value;

  return {
    scheme: "file",
    backend: new FileSystemBackend(),
    ref: {
      key: path.resolve(localPath),
    },
    keyStyle: "path",
  };
}

function assertDifferentKeySpace(source: SourceLocation, dest: ParsedLocation): void {
  if (source.scheme !== dest.scheme) {
    return;
  }

  if (source.scheme === "s3") {
    if (source.ref.bucket !== dest.ref.bucket) {
      return;
    }

    if (prefixesOverlap(source.ref.key, dest.ref.key)) {
      throw new Error("--dest must not overlap the source S3 key space");
    }

    return;
  }

  if (source.sourceKind === "file") {
    if (path.resolve(source.ref.key) === path.resolve(dest.ref.key)) {
      throw new Error("--dest must differ from the source file");
    }
    return;
  }

  if (prefixesOverlap(path.resolve(source.ref.key), path.resolve(dest.ref.key))) {
    throw new Error("--dest must not overlap the source local path space");
  }
}

function prefixesOverlap(left: string, right: string): boolean {
  if (!left || !right) {
    return true;
  }

  const normalizedLeft = left.endsWith("/") ? left : `${left}/`;
  const normalizedRight = right.endsWith("/") ? right : `${right}/`;

  return normalizedLeft.startsWith(normalizedRight) || normalizedRight.startsWith(normalizedLeft);
}

function parseStrategy(value: string): "auto" | "strip" | "frame" {
  if (value === "auto" || value === "strip" || value === "frame") {
    return value;
  }

  throw new InvalidArgumentError("strategy must be auto, strip, or frame");
}

function parseFrameSelect(value: string): FrameSelect {
  const allowed = new Set([
    "auto",
    "first",
    "last",
    "max-delay",
    "middle-time",
    "max-coverage",
    "max-entropy",
  ]);

  if (allowed.has(value) || /^index:-?\d+$/.test(value)) {
    return value as FrameSelect;
  }

  throw new InvalidArgumentError("invalid frame selector");
}

function parseClassifyMode(value: string): "range" | "full" {
  if (value === "range" || value === "full") {
    return value;
  }

  throw new InvalidArgumentError("classify-mode must be range or full");
}

function parseOverwrite(value: string): "skip" | "overwrite" {
  if (value === "skip" || value === "overwrite") {
    return value;
  }

  throw new InvalidArgumentError("overwrite must be skip or overwrite");
}

function parseLogLevel(value: string): "silent" | "info" | "debug" {
  if (value === "silent" || value === "info" || value === "debug") {
    return value;
  }

  throw new InvalidArgumentError("log-level must be silent, info, or debug");
}

function parseInteger(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) {
    throw new InvalidArgumentError("value must be an integer");
  }

  return parsed;
}

function parsePositiveInteger(value: string): number {
  const parsed = parseInteger(value);
  if (parsed < 1) {
    throw new InvalidArgumentError("value must be greater than 0");
  }

  return parsed;
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function createLogger(level: "silent" | "info" | "debug"): Logger {
  return {
    info(message, details) {
      if (level === "info" || level === "debug") {
        console.log(formatLog("info", message, details));
      }
    },
    debug(message, details) {
      if (level === "debug") {
        console.log(formatLog("debug", message, details));
      }
    },
    error(message, details) {
      if (level !== "silent") {
        console.error(formatLog("error", message, details));
      }
    },
  };
}

function formatLog(level: string, message: string, details?: Record<string, unknown>): string {
  return details
    ? JSON.stringify({ level, message, ...details })
    : JSON.stringify({ level, message });
}
