import { deflateSync } from "node:zlib";
import sharp from "sharp";

const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface FixtureImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export function createPngFixture(): FixtureImage {
  const width = 2;
  const height = 1;
  const pixels = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255]);

  return {
    bytes: buildPng(width, height, pixels),
    width,
    height,
  };
}

export function createPartialFrameApngFixture(): FixtureImage {
  const width = 3;
  const height = 2;
  const frame0 = new Uint8Array(width * height * 4);
  frame0.set([255, 0, 0, 255], 0);

  const frame1Partial = Uint8Array.from([0, 0, 255, 255]);
  const chunks = [
    PNG_SIGNATURE,
    chunk("IHDR", ihdr(width, height)),
    chunk("acTL", uint32s([2, 0])),
    chunk("fcTL", frameControl(0, width, height, 0, 0, 1, 10, 0, 0)),
    chunk("IDAT", zlibImageData(width, height, frame0)),
    chunk("fcTL", frameControl(1, 1, 1, 2, 1, 3, 10, 0, 0)),
    chunk("fdAT", concat([uint32(2), zlibImageData(1, 1, frame1Partial)])),
    chunk("IEND", new Uint8Array()),
  ];

  return {
    bytes: concat(chunks),
    width,
    height,
  };
}

export function createApngWithActlImmediatelyBeforeIdat(): Uint8Array {
  const width = 1;
  const height = 1;
  const pixels = Uint8Array.from([255, 255, 255, 255]);

  return concat([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr(width, height)),
    chunk("acTL", uint32s([1, 0])),
    chunk("IDAT", zlibImageData(width, height, pixels)),
    chunk("IEND", new Uint8Array()),
  ]);
}

export async function createStaticWebpFixture(): Promise<FixtureImage> {
  const width = 2;
  const height = 1;
  const rgba = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255]);
  const bytes = await sharp(Buffer.from(rgba), {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .webp({ lossless: true })
    .toBuffer();

  return {
    bytes,
    width,
    height,
  };
}

export async function createAnimatedWebpFixture(): Promise<FixtureImage> {
  const width = 3;
  const height = 2;
  const frame0 = new Uint8Array(width * height * 4);
  const frame1 = new Uint8Array(width * height * 4);

  frame0.set([255, 0, 0, 255], 0);
  frame1.set([0, 0, 255, 255], (width + 2) * 4);

  const frame0Png = await sharp(Buffer.from(frame0), {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
  const frame1Png = await sharp(Buffer.from(frame1), {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
  const bytes = await sharp([frame0Png, frame1Png], {
    join: {
      animated: true,
    },
  })
    .webp({
      lossless: true,
      delay: [100, 300],
      loop: 0,
    })
    .toBuffer();

  return {
    bytes,
    width,
    height,
  };
}

export function listChunkTypes(input: Uint8Array): string[] {
  const types: string[] = [];
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  let offset = 8;

  while (offset + 8 <= input.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(
      input[offset + 4]!,
      input[offset + 5]!,
      input[offset + 6]!,
      input[offset + 7]!,
    );
    types.push(type);
    offset += 12 + length;

    if (type === "IEND") {
      break;
    }
  }

  return types;
}

function buildPng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  return concat([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr(width, height)),
    chunk("IDAT", zlibImageData(width, height, rgba)),
    chunk("IEND", new Uint8Array()),
  ]);
}

function ihdr(width: number, height: number): Uint8Array {
  return concat([uint32(width), uint32(height), Uint8Array.from([8, 6, 0, 0, 0])]);
}

function frameControl(
  sequenceNumber: number,
  width: number,
  height: number,
  xOffset: number,
  yOffset: number,
  delayNum: number,
  delayDen: number,
  disposeOp: number,
  blendOp: number,
): Uint8Array {
  return concat([
    uint32(sequenceNumber),
    uint32(width),
    uint32(height),
    uint32(xOffset),
    uint32(yOffset),
    uint16(delayNum),
    uint16(delayDen),
    Uint8Array.from([disposeOp, blendOp]),
  ]);
}

function zlibImageData(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const rowBytes = width * 4;
  const raw = new Uint8Array(height * (rowBytes + 1));

  for (let row = 0; row < height; row += 1) {
    const rawOffset = row * (rowBytes + 1);
    raw[rawOffset] = 0;
    raw.set(rgba.subarray(row * rowBytes, (row + 1) * rowBytes), rawOffset + 1);
  }

  return deflateSync(raw);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Buffer.from(type, "ascii");
  const crcInput = concat([typeBytes, data]);
  return concat([uint32(data.length), typeBytes, data, uint32(crc32(crcInput))]);
}

function uint32(value: number): Uint8Array {
  const output = new Uint8Array(4);
  new DataView(output.buffer).setUint32(0, value);
  return output;
}

function uint32s(values: readonly number[]): Uint8Array {
  return concat(values.map((value) => uint32(value)));
}

function uint16(value: number): Uint8Array {
  const output = new Uint8Array(2);
  new DataView(output.buffer).setUint16(0, value);
  return output;
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((size, chunk) => size + chunk.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }

  return output;
}

function crc32(input: Uint8Array): number {
  let crc = 0xffffffff;

  for (const byte of input) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}
