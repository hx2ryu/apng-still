import sharp from "sharp";
import {
  type AnimatedImageClassification,
  type OutputImageFormat,
  classifyImage,
  contentTypeForFormat,
  extensionForFormat,
  isAnimatedClassification,
  outputFormatForClassification,
} from "./classify.js";
import { decodeFrames } from "./frames.js";
import { type FrameSelect, selectFrameIndex } from "./select.js";
import { stripToStaticPng } from "./strip.js";

export type FlattenStrategy = "auto" | "strip" | "frame";
export type AppliedFlattenStrategy = "strip" | "frame";

export interface FlattenOptions {
  strategy?: FlattenStrategy;
  frameSelect?: FrameSelect;
  alphaThreshold?: number;
  classification?: AnimatedImageClassification;
}

export interface FlattenResult {
  output: Uint8Array;
  strategy: AppliedFlattenStrategy;
  classification: AnimatedImageClassification;
  format: OutputImageFormat;
  contentType: string;
  extension: string;
  frameIndex?: number;
  bytesIn: number;
  bytesOut: number;
}

export async function flatten(
  input: Uint8Array,
  options: FlattenOptions = {},
): Promise<FlattenResult> {
  const classification = options.classification ?? classifyAnimatedInput(input);
  const format = outputFormatForClassification(classification);
  const strategy = resolveStrategy(options.strategy ?? "auto", classification);

  if (strategy === "strip") {
    const output = stripToStaticPng(input);
    return {
      output,
      strategy,
      classification,
      format,
      contentType: contentTypeForFormat(format),
      extension: extensionForFormat(format),
      bytesIn: input.length,
      bytesOut: output.length,
    };
  }

  if (strategy !== "frame") {
    throw new Error(`Unsupported flatten strategy: ${strategy}`);
  }

  const frames = await decodeFrames(input, classification);
  const frameIndex = selectFrameIndex(frames, options.frameSelect ?? "auto", {
    alphaThreshold: options.alphaThreshold,
  });
  const selectedFrame = frames[frameIndex]!;
  const encoder = sharp(Buffer.from(selectedFrame.rgba), {
    raw: {
      width: selectedFrame.width,
      height: selectedFrame.height,
      channels: 4,
    },
  });
  const output = await (format === "webp" ? encoder.webp() : encoder.png()).toBuffer();

  return {
    output,
    strategy,
    classification,
    format,
    contentType: contentTypeForFormat(format),
    extension: extensionForFormat(format),
    frameIndex,
    bytesIn: input.length,
    bytesOut: output.length,
  };
}

function classifyAnimatedInput(input: Uint8Array): AnimatedImageClassification {
  const classification = classifyImage(input);
  if (!isAnimatedClassification(classification)) {
    throw new Error(`Input is not animated: ${classification}`);
  }

  return classification;
}

function resolveStrategy(
  strategy: FlattenStrategy,
  classification: AnimatedImageClassification,
): AppliedFlattenStrategy {
  if (strategy === "auto") {
    return classification === "apng" ? "strip" : "frame";
  }

  if (strategy === "strip" && classification !== "apng") {
    throw new Error("strip strategy is only supported for APNG inputs");
  }

  return strategy;
}
