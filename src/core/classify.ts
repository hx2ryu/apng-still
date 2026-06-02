import { assertPngSignature, getDataView, hasPngSignature, readChunkType } from "./png.js";

export type PngClassification = "apng" | "png";
export type PrefixPngClassification = PngClassification | "inconclusive";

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
