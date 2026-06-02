import sharp from "sharp";
import type { DecodedFrame } from "./frames.js";

const RIFF = "RIFF";
const WEBP = "WEBP";
const VP8X_ANIMATION_FLAG = 0x02;
const TRANSPARENT: [number, number, number, number] = [0, 0, 0, 0];

export interface WebpChunk {
  offset: number;
  type: string;
  length: number;
  dataOffset: number;
  end: number;
}

export interface WebpAnimationInfo {
  background: [number, number, number, number];
  loopCount: number;
  frames: WebpFrameControl[];
}

export interface WebpFrameControl {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  delayMs: number;
  noBlend: boolean;
  disposeToBackground: boolean;
}

interface SharpMetadata {
  format?: string;
  width?: number;
  height?: number;
  pages?: number;
  pageHeight?: number;
  delay?: number[];
}

export function hasWebpSignature(input: Uint8Array): boolean {
  return input.length >= 12 && readAscii(input, 0, 4) === RIFF && readAscii(input, 8, 4) === WEBP;
}

export function parseWebpAnimation(input: Uint8Array): WebpAnimationInfo {
  assertWebpSignature(input);

  let background: [number, number, number, number] = [0, 0, 0, 0];
  let loopCount = 0;
  const frames: WebpFrameControl[] = [];

  for (const chunk of iterateWebpChunks(input)) {
    if (chunk.type === "ANIM" && chunk.length >= 6) {
      background = [
        input[chunk.dataOffset + 2]!,
        input[chunk.dataOffset + 1]!,
        input[chunk.dataOffset]!,
        input[chunk.dataOffset + 3]!,
      ];
      loopCount = readUint16Le(input, chunk.dataOffset + 4);
      continue;
    }

    if (chunk.type === "ANMF" && chunk.length >= 16) {
      const flags = input[chunk.dataOffset + 15]!;
      frames.push({
        index: frames.length,
        x: readUint24Le(input, chunk.dataOffset) * 2,
        y: readUint24Le(input, chunk.dataOffset + 3) * 2,
        width: readUint24Le(input, chunk.dataOffset + 6) + 1,
        height: readUint24Le(input, chunk.dataOffset + 9) + 1,
        delayMs: readUint24Le(input, chunk.dataOffset + 12),
        noBlend: (flags & 0x02) !== 0,
        disposeToBackground: (flags & 0x01) !== 0,
      });
    }
  }

  return {
    background,
    loopCount,
    frames,
  };
}

export function classifyWebp(input: Uint8Array): "animated-webp" | "webp" {
  assertWebpSignature(input);

  for (const chunk of iterateWebpChunks(input)) {
    if (chunk.type === "VP8X" && chunk.length >= 1) {
      return (input[chunk.dataOffset]! & VP8X_ANIMATION_FLAG) !== 0 ? "animated-webp" : "webp";
    }

    if (chunk.type === "ANIM" || chunk.type === "ANMF") {
      return "animated-webp";
    }

    if (chunk.type === "VP8 " || chunk.type === "VP8L") {
      return "webp";
    }
  }

  return "webp";
}

export function classifyWebpPrefix(input: Uint8Array): "animated-webp" | "webp" | "inconclusive" {
  if (input.length < 12) {
    return "inconclusive";
  }

  if (!hasWebpSignature(input)) {
    throw new Error("Not a WebP");
  }

  let offset = 12;

  while (offset + 8 <= input.length) {
    const type = readAscii(input, offset, 4);
    const length = readUint32Le(input, offset + 4);
    const dataOffset = offset + 8;

    if (type === "VP8X" && dataOffset + 1 <= input.length) {
      return (input[dataOffset]! & VP8X_ANIMATION_FLAG) !== 0 ? "animated-webp" : "webp";
    }

    if (type === "ANIM" || type === "ANMF") {
      return "animated-webp";
    }

    if (type === "VP8 " || type === "VP8L") {
      return "webp";
    }

    const nextOffset = dataOffset + length + (length % 2);
    if (nextOffset > input.length) {
      return "inconclusive";
    }

    offset = nextOffset;
  }

  return "inconclusive";
}

export async function decodeWebpFrames(input: Uint8Array): Promise<DecodedFrame[]> {
  const metadata = (await sharp(Buffer.from(input), {
    animated: true,
  }).metadata()) as SharpMetadata;

  if (metadata.format !== "webp") {
    throw new Error("Not a WebP");
  }

  const pages = metadata.pages ?? 1;
  const pageHeight = metadata.pageHeight ?? metadata.height;
  const width = metadata.width;

  if (!width || !pageHeight) {
    throw new Error("Unable to read WebP frame dimensions");
  }

  const { data, info } = await sharp(Buffer.from(input), { animated: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const animation = parseWebpAnimation(input);
  const controls = animation.frames.length === pages ? animation.frames : undefined;
  const frameArea = width * pageHeight * 4;
  const canvas = new Uint8Array(frameArea);
  const frames: DecodedFrame[] = [];
  let previousControl: WebpFrameControl | undefined;

  fillRect(canvas, width, 0, 0, width, pageHeight, TRANSPARENT);

  for (let index = 0; index < pages; index += 1) {
    if (previousControl?.disposeToBackground) {
      fillRect(
        canvas,
        width,
        previousControl.x,
        previousControl.y,
        previousControl.width,
        previousControl.height,
        TRANSPARENT,
      );
    }

    const page = data.subarray(index * frameArea, (index + 1) * frameArea);
    const control =
      controls?.[index] ??
      ({
        index,
        x: 0,
        y: 0,
        width,
        height: pageHeight,
        delayMs: metadata.delay?.[index] ?? 0,
        noBlend: true,
        disposeToBackground: false,
      } satisfies WebpFrameControl);

    compositePage(canvas, page, width, control);
    frames.push({
      index,
      width,
      height: pageHeight,
      rgba: canvas.slice(),
      delayMs: metadata.delay?.[index] ?? control.delayMs,
    });
    previousControl = control;
  }

  if (info.channels !== 4) {
    throw new Error("Expected RGBA data from WebP decoder");
  }

  return frames;
}

export function* iterateWebpChunks(input: Uint8Array): Iterable<WebpChunk> {
  assertWebpSignature(input);

  let offset = 12;
  while (offset + 8 <= input.length) {
    const length = readUint32Le(input, offset + 4);
    const dataOffset = offset + 8;
    const end = dataOffset + length;

    if (end > input.length) {
      throw new Error("Truncated WebP chunk data");
    }

    yield {
      offset,
      type: readAscii(input, offset, 4),
      length,
      dataOffset,
      end,
    };

    offset = end + (length % 2);
  }
}

function assertWebpSignature(input: Uint8Array): void {
  if (!hasWebpSignature(input)) {
    throw new Error("Not a WebP");
  }
}

function compositePage(
  canvas: Uint8Array,
  page: Uint8Array,
  canvasWidth: number,
  control: WebpFrameControl,
): void {
  for (let y = 0; y < control.height; y += 1) {
    for (let x = 0; x < control.width; x += 1) {
      const canvasOffset = ((control.y + y) * canvasWidth + control.x + x) * 4;
      const sourceOffset = ((control.y + y) * canvasWidth + control.x + x) * 4;

      if (control.noBlend) {
        canvas.set(page.subarray(sourceOffset, sourceOffset + 4), canvasOffset);
      } else {
        alphaBlend(canvas, canvasOffset, page, sourceOffset);
      }
    }
  }
}

function alphaBlend(
  destination: Uint8Array,
  destinationOffset: number,
  source: Uint8Array,
  sourceOffset: number,
): void {
  const sourceAlpha = source[sourceOffset + 3]! / 255;
  const destinationAlpha = destination[destinationOffset + 3]! / 255;
  const outputAlpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);

  if (outputAlpha === 0) {
    destination[destinationOffset] = 0;
    destination[destinationOffset + 1] = 0;
    destination[destinationOffset + 2] = 0;
    destination[destinationOffset + 3] = 0;
    return;
  }

  for (let channel = 0; channel < 3; channel += 1) {
    destination[destinationOffset + channel] = Math.round(
      (source[sourceOffset + channel]! * sourceAlpha +
        destination[destinationOffset + channel]! * destinationAlpha * (1 - sourceAlpha)) /
        outputAlpha,
    );
  }

  destination[destinationOffset + 3] = Math.round(outputAlpha * 255);
}

function fillRect(
  canvas: Uint8Array,
  canvasWidth: number,
  x: number,
  y: number,
  width: number,
  height: number,
  color: [number, number, number, number],
): void {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      const offset = (row * canvasWidth + column) * 4;
      canvas.set(color, offset);
    }
  }
}

function readAscii(input: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...input.subarray(offset, offset + length));
}

function readUint16Le(input: Uint8Array, offset: number): number {
  return input[offset]! | (input[offset + 1]! << 8);
}

function readUint24Le(input: Uint8Array, offset: number): number {
  return input[offset]! | (input[offset + 1]! << 8) | (input[offset + 2]! << 16);
}

function readUint32Le(input: Uint8Array, offset: number): number {
  return (
    (input[offset]! |
      (input[offset + 1]! << 8) |
      (input[offset + 2]! << 16) |
      (input[offset + 3]! << 24)) >>>
    0
  );
}
