import { APNG_CHUNK_TYPES, assertPngSignature, concatUint8Arrays, readPngChunk } from "./png.js";

export function stripToStaticPng(input: Uint8Array): Uint8Array {
  assertPngSignature(input);

  const outputChunks: Uint8Array[] = [input.subarray(0, 8)];
  let offset = 8;
  let sawIend = false;

  while (offset < input.length) {
    const chunk = readPngChunk(input, offset);

    if (!APNG_CHUNK_TYPES.has(chunk.type)) {
      outputChunks.push(input.subarray(chunk.offset, chunk.end));
    }

    offset = chunk.end;
    if (chunk.type === "IEND") {
      sawIend = true;
      break;
    }
  }

  if (!sawIend) {
    throw new Error("PNG ended before IEND");
  }

  return concatUint8Arrays(outputChunks);
}
