import { describe, expect, it } from "vitest";
import {
  classifyImage,
  classifyImagePrefix,
  classifyPng,
  classifyPngPrefix,
} from "../src/core/classify.js";
import { decodeFrames } from "../src/core/frames.js";
import { computeAllFrameMetrics, computeEntropy } from "../src/core/metrics.js";
import { selectFrameIndex } from "../src/core/select.js";
import { stripToStaticPng } from "../src/core/strip.js";
import { parseWebpAnimation } from "../src/core/webp.js";
import {
  createAnimatedWebpFixture,
  createApngWithActlImmediatelyBeforeIdat,
  createPartialFrameApngFixture,
  createPngFixture,
  createStaticWebpFixture,
  listChunkTypes,
} from "./helpers/png-fixtures.js";

describe("classification", () => {
  it("classifies ordinary PNG and APNG by content", () => {
    expect(classifyPng(createPngFixture().bytes)).toBe("png");
    expect(classifyPng(createPartialFrameApngFixture().bytes)).toBe("apng");
  });

  it("classifies static and animated WebP by content", async () => {
    expect(classifyImage((await createStaticWebpFixture()).bytes)).toBe("webp");
    expect(classifyImage((await createAnimatedWebpFixture()).bytes)).toBe("animated-webp");
  });

  it("detects acTL immediately before IDAT", () => {
    expect(classifyPng(createApngWithActlImmediatelyBeforeIdat())).toBe("apng");
  });

  it("returns inconclusive for truncated ranged PNG prefixes", () => {
    const apng = createPartialFrameApngFixture().bytes;
    expect(classifyPngPrefix(apng.subarray(0, 20))).toBe("inconclusive");
  });

  it("classifies a ranged ordinary PNG after seeing the IDAT header", () => {
    const png = createPngFixture().bytes;
    const idatOffset = listChunkTypes(png).includes("IDAT")
      ? findChunkOffset(png, "IDAT")
      : png.length;

    expect(classifyPngPrefix(png.subarray(0, idatOffset + 8))).toBe("png");
  });

  it("classifies a ranged animated WebP after seeing the VP8X animation flag", async () => {
    const webp = (await createAnimatedWebpFixture()).bytes;

    expect(classifyImagePrefix(webp.subarray(0, 21))).toBe("animated-webp");
  });
});

describe("stripToStaticPng", () => {
  it("removes APNG chunks and leaves a valid default-image PNG", async () => {
    const apng = createPartialFrameApngFixture().bytes;
    const stripped = stripToStaticPng(apng);
    const chunkTypes = listChunkTypes(stripped);

    expect(chunkTypes).not.toContain("acTL");
    expect(chunkTypes).not.toContain("fcTL");
    expect(chunkTypes).not.toContain("fdAT");
    expect(classifyPng(stripped)).toBe("png");

    const frames = await decodeFrames(stripped);
    expect(frames).toHaveLength(1);
    expect(pixelAt(frames[0]!, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(frames[0]!, 2, 1)).toEqual([0, 0, 0, 0]);
  });
});

describe("decodeFrames", () => {
  it("returns fully composited RGBA frames for optimized partial-frame APNGs", async () => {
    const frames = await decodeFrames(createPartialFrameApngFixture().bytes);

    expect(frames).toHaveLength(2);
    expect(frames[0]!.delayMs).toBe(100);
    expect(frames[1]!.delayMs).toBe(300);
    expect(pixelAt(frames[1]!, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(frames[1]!, 2, 1)).toEqual([0, 0, 255, 255]);
  });

  it("returns RGBA frames for animated WebP and honors parsed frame controls", async () => {
    const fixture = await createAnimatedWebpFixture();
    const animation = parseWebpAnimation(fixture.bytes);
    const frames = await decodeFrames(fixture.bytes, "animated-webp");

    expect(frames).toHaveLength(2);
    expect(animation.frames).toHaveLength(2);
    expect(frames[0]!.delayMs).toBe(100);
    expect(frames[1]!.delayMs).toBe(300);
    expect(pixelAt(frames[0]!, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(frames[1]!, 2, 1)).toEqual([0, 0, 255, 255]);

    if (!animation.frames[0]!.disposeToBackground) {
      expect(pixelAt(frames[1]!, 0, 0)).toEqual([255, 0, 0, 255]);
    }
  });
});

describe("metrics and selectFrameIndex", () => {
  it("computes coverage and entropy over visible pixels", async () => {
    const frames = await decodeFrames(createPartialFrameApngFixture().bytes);
    const metrics = computeAllFrameMetrics(frames, { alphaThreshold: 16 });

    expect(metrics[0]!.coverage).toBeCloseTo(1 / 6);
    expect(metrics[1]!.coverage).toBeCloseTo(2 / 6);
    expect(metrics[0]!.entropy).toBe(0);
    expect(computeEntropy(frames[1]!, { alphaThreshold: 16 })).toBeGreaterThan(0);
  });

  it("selects frames by every heuristic", async () => {
    const frames = await decodeFrames(createPartialFrameApngFixture().bytes);

    expect(selectFrameIndex(frames, "first")).toBe(0);
    expect(selectFrameIndex(frames, "last")).toBe(1);
    expect(selectFrameIndex(frames, "max-delay")).toBe(1);
    expect(selectFrameIndex(frames, "middle-time")).toBe(1);
    expect(selectFrameIndex(frames, "max-coverage")).toBe(1);
    expect(selectFrameIndex(frames, "max-entropy")).toBe(1);
    expect(selectFrameIndex(frames, "index:0")).toBe(0);
    expect(selectFrameIndex(frames, "index:-1")).toBe(1);
    expect(selectFrameIndex(frames, "auto")).toBe(1);
  });

  it("uses max-delay tiebreakers: coverage, then later index", async () => {
    const frames = (await decodeFrames(createPartialFrameApngFixture().bytes)).map((frame) => ({
      ...frame,
      delayMs: 100,
    }));

    expect(selectFrameIndex(frames, "max-delay")).toBe(1);
  });
});

function pixelAt(
  frame: { width: number; rgba: Uint8Array },
  x: number,
  y: number,
): [number, number, number, number] {
  const offset = (y * frame.width + x) * 4;
  return [
    frame.rgba[offset]!,
    frame.rgba[offset + 1]!,
    frame.rgba[offset + 2]!,
    frame.rgba[offset + 3]!,
  ];
}

function findChunkOffset(input: Uint8Array, type: string): number {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  let offset = 8;

  while (offset + 8 <= input.length) {
    const length = view.getUint32(offset);
    const currentType = String.fromCharCode(
      input[offset + 4]!,
      input[offset + 5]!,
      input[offset + 6]!,
      input[offset + 7]!,
    );

    if (currentType === type) {
      return offset;
    }

    offset += 12 + length;
  }

  throw new Error(`Chunk not found: ${type}`);
}
