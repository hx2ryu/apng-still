import sharp from "sharp";
import { decodeFrames } from "./frames.js";
import { type FrameSelect, selectFrameIndex } from "./select.js";
import { stripToStaticPng } from "./strip.js";

export type FlattenStrategy = "strip" | "frame";

export interface FlattenOptions {
  strategy?: FlattenStrategy;
  frameSelect?: FrameSelect;
  alphaThreshold?: number;
}

export interface FlattenResult {
  output: Uint8Array;
  strategy: FlattenStrategy;
  frameIndex?: number;
  bytesIn: number;
  bytesOut: number;
}

export async function flatten(
  input: Uint8Array,
  options: FlattenOptions = {},
): Promise<FlattenResult> {
  const strategy = options.strategy ?? "strip";

  if (strategy === "strip") {
    const output = stripToStaticPng(input);
    return {
      output,
      strategy,
      bytesIn: input.length,
      bytesOut: output.length,
    };
  }

  if (strategy !== "frame") {
    throw new Error(`Unsupported flatten strategy: ${strategy}`);
  }

  const frames = decodeFrames(input);
  const frameIndex = selectFrameIndex(frames, options.frameSelect ?? "auto", {
    alphaThreshold: options.alphaThreshold,
  });
  const selectedFrame = frames[frameIndex]!;
  const output = await sharp(Buffer.from(selectedFrame.rgba), {
    raw: {
      width: selectedFrame.width,
      height: selectedFrame.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();

  return {
    output,
    strategy,
    frameIndex,
    bytesIn: input.length,
    bytesOut: output.length,
  };
}
