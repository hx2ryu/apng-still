import { assertPngSignature, getDataView, hasPngSignature, readChunkType } from "./png.js";
import { classifyWebp, classifyWebpPrefix, hasWebpSignature } from "./webp.js";

export type PngClassification = "apng" | "png";
export type PrefixPngClassification = PngClassification | "inconclusive";
export type ImageClassification = PngClassification | "animated-webp" | "webp";
export type PrefixImageClassification = ImageClassification | "inconclusive";
export type AnimatedImageClassification = "apng" | "animated-webp";
export type OutputImageFormat = "png" | "webp";

export function classifyPng(input: Uint8Array): PngClassification {
  assertPngSignature(input);

  const view = getDataView(input);
  let offset = 8;

  while (offset + 8 <= input.length) {
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    const type = readChunkType(input, offset);

    if (type === "acTL") {
      return "apng";
    }
    if (type === "IDAT") {
      return "png";
    }

    if (end > input.length) {
      throw new Error("Truncated PNG chunk data");
    }

    offset = end;
  }

  throw new Error("PNG ended before IDAT");
}

export function classifyPngPrefix(input: Uint8Array): PrefixPngClassification {
  if (input.length < 8) {
    return "inconclusive";
  }
  if (!hasPngSignature(input)) {
    throw new Error("Not a PNG");
  }

  const view = getDataView(input);
  let offset = 8;

  while (offset + 8 <= input.length) {
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    const type = readChunkType(input, offset);

    if (type === "acTL") {
      return "apng";
    }
    if (type === "IDAT") {
      return "png";
    }

    if (end > input.length) {
      return "inconclusive";
    }

    offset = end;
  }

  return "inconclusive";
}

export function classifyImage(input: Uint8Array): ImageClassification {
  if (hasPngSignature(input)) {
    return classifyPng(input);
  }

  if (hasWebpSignature(input)) {
    return classifyWebp(input);
  }

  throw new Error("Unsupported image format");
}

export function classifyImagePrefix(input: Uint8Array): PrefixImageClassification {
  if (input.length < 12) {
    if (input.length >= 8 && hasPngSignature(input)) {
      return classifyPngPrefix(input);
    }
    return "inconclusive";
  }

  if (hasPngSignature(input)) {
    return classifyPngPrefix(input);
  }

  if (hasWebpSignature(input)) {
    return classifyWebpPrefix(input);
  }

  throw new Error("Unsupported image format");
}

export function isAnimatedClassification(
  classification: ImageClassification,
): classification is AnimatedImageClassification {
  return classification === "apng" || classification === "animated-webp";
}

export function outputFormatForClassification(
  classification: AnimatedImageClassification,
): OutputImageFormat {
  return classification === "animated-webp" ? "webp" : "png";
}

export function contentTypeForFormat(format: OutputImageFormat): string {
  return format === "webp" ? "image/webp" : "image/png";
}

export function extensionForFormat(format: OutputImageFormat): string {
  return format === "webp" ? ".webp" : ".png";
}
