import path from "node:path";
import { type OutputImageFormat, extensionForFormat } from "../core/classify.js";
import type { AppliedFlattenStrategy } from "../core/flatten.js";

export interface BuildOutputKeyOptions {
  relativeKey: string;
  strategy: AppliedFlattenStrategy;
  outputFormat: OutputImageFormat;
  frameIndex?: number;
  annotateFrame?: boolean;
  nameTemplate?: string;
}

export function buildOutputKey(options: BuildOutputKeyOptions): string {
  const normalizedRelativeKey = normalizeKey(options.relativeKey);
  const directory = directoryToken(normalizedRelativeKey);
  const basename = path.posix.basename(normalizedRelativeKey);
  const name = basename.includes(".") ? basename.slice(0, basename.lastIndexOf(".")) : basename;
  const frame = options.frameIndex === undefined ? "" : String(options.frameIndex);
  const frameSuffix =
    options.strategy === "frame" && options.annotateFrame !== false && frame ? `.f${frame}` : "";

  const template =
    options.nameTemplate ?? `{dir}{name}{frameSuffix}${extensionForFormat(options.outputFormat)}`;

  return normalizeKey(
    template
      .replaceAll("{dir}", directory)
      .replaceAll("{name}", name)
      .replaceAll("{strategy}", options.strategy)
      .replaceAll("{frame}", frame)
      .replaceAll("{frameSuffix}", frameSuffix),
  );
}

export function joinDestinationKey(
  destPrefix: string,
  outputKey: string,
  keyStyle: "object" | "path" = "object",
): string {
  if (keyStyle === "path") {
    return path.resolve(destPrefix, outputKey);
  }

  const normalizedPrefix = normalizeKey(destPrefix);
  const trimmedPrefix = normalizedPrefix.endsWith("/")
    ? normalizedPrefix.slice(0, -1)
    : normalizedPrefix;
  const trimmedOutput = normalizeKey(outputKey).replace(/^\/+/, "");

  return trimmedPrefix ? `${trimmedPrefix}/${trimmedOutput}` : trimmedOutput;
}

export function makeRelativeKey(
  sourcePrefix: string,
  objectKey: string,
  keyStyle: "object" | "path",
  sourceKind: "file" | "prefix" = "prefix",
): string {
  if (sourceKind === "file") {
    return keyStyle === "path" ? path.basename(objectKey) : path.posix.basename(objectKey);
  }

  if (keyStyle === "path") {
    return normalizeKey(path.relative(path.resolve(sourcePrefix), path.resolve(objectKey)));
  }

  const normalizedPrefix = normalizeKey(sourcePrefix);
  const normalizedKey = normalizeKey(objectKey);
  const prefix = normalizedPrefix.endsWith("/") ? normalizedPrefix : `${normalizedPrefix}/`;

  if (normalizedKey === normalizedPrefix) {
    return path.posix.basename(normalizedKey);
  }

  if (normalizedKey.startsWith(prefix)) {
    return normalizedKey.slice(prefix.length);
  }

  return path.posix.basename(normalizedKey);
}

export function normalizeKey(key: string): string {
  return key.replaceAll("\\", "/").replace(/\/+/g, "/");
}

function directoryToken(relativeKey: string): string {
  const directory = path.posix.dirname(relativeKey);
  return directory === "." ? "" : `${directory}/`;
}
