export const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const APNG_CHUNK_TYPES = new Set(["acTL", "fcTL", "fdAT"]);

export interface PngChunk {
  offset: number;
  length: number;
  type: string;
  end: number;
}

export function hasPngSignature(input: Uint8Array): boolean {
  if (input.length < PNG_SIGNATURE.length) {
    return false;
  }

  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (input[index] !== PNG_SIGNATURE[index]) {
      return false;
    }
  }

  return true;
}

export function assertPngSignature(input: Uint8Array): void {
  if (!hasPngSignature(input)) {
    throw new Error("Not a PNG");
  }
}

export function readChunkType(input: Uint8Array, offset: number): string {
  return String.fromCharCode(
    input[offset + 4]!,
    input[offset + 5]!,
    input[offset + 6]!,
    input[offset + 7]!,
  );
}

export function getDataView(input: Uint8Array): DataView {
  return new DataView(input.buffer, input.byteOffset, input.byteLength);
}

export function readPngChunk(input: Uint8Array, offset: number): PngChunk {
  if (offset + 8 > input.length) {
    throw new Error("Truncated PNG chunk header");
  }

  const view = getDataView(input);
  const length = view.getUint32(offset);
  const end = offset + 12 + length;

  if (end > input.length) {
    throw new Error("Truncated PNG chunk data");
  }

  return {
    offset,
    length,
    type: readChunkType(input, offset),
    end,
  };
}

export function concatUint8Arrays(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((size, chunk) => size + chunk.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }

  return output;
}

export function toExactArrayBuffer(input: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy.buffer;
}
