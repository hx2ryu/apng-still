import UPNG from "upng-js";
import { toExactArrayBuffer } from "./png.js";

interface UpngFrame {
  delay?: number;
}

interface UpngDecoded {
  width: number;
  height: number;
  frames?: UpngFrame[];
}

export interface DecodedFrame {
  index: number;
  width: number;
  height: number;
  rgba: Uint8Array;
  delayMs: number;
}

export function decodeFrames(input: Uint8Array): DecodedFrame[] {
  const decoded = UPNG.decode(toExactArrayBuffer(input)) as UpngDecoded;
  const rgbaFrames = UPNG.toRGBA8(decoded) as Array<ArrayBuffer | Uint8Array>;

  return rgbaFrames.map((rgba, index) => {
    const frameBytes = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba);
    const delayMs = Math.max(0, Math.round(decoded.frames?.[index]?.delay ?? 0));

    return {
      index,
      width: decoded.width,
      height: decoded.height,
      rgba: frameBytes,
      delayMs,
    };
  });
}
