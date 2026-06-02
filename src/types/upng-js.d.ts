declare module "upng-js" {
  interface UpngModule {
    decode(input: ArrayBuffer): unknown;
    toRGBA8(decoded: unknown): Array<ArrayBuffer | Uint8Array>;
    encode(
      buffers: Array<ArrayBuffer | Uint8Array>,
      width: number,
      height: number,
      colors?: number,
      delays?: number[],
    ): ArrayBuffer;
  }

  const UPNG: UpngModule;
  export default UPNG;
}
