export {
  classifyImage,
  classifyImagePrefix,
  classifyPng,
  classifyPngPrefix,
  contentTypeForFormat,
  extensionForFormat,
  isAnimatedClassification,
  outputFormatForClassification,
} from "./core/classify.js";
export type {
  AnimatedImageClassification,
  ImageClassification,
  OutputImageFormat,
  PngClassification,
  PrefixImageClassification,
  PrefixPngClassification,
} from "./core/classify.js";
export { flatten } from "./core/flatten.js";
export type { FlattenOptions, FlattenResult, FlattenStrategy } from "./core/flatten.js";
export { decodeApngFrames, decodeFrames } from "./core/frames.js";
export type { DecodedFrame } from "./core/frames.js";
export {
  computeAllFrameMetrics,
  computeCoverage,
  computeEntropy,
  computeFrameMetrics,
} from "./core/metrics.js";
export type { FrameMetrics, MetricOptions } from "./core/metrics.js";
export { selectFrameIndex } from "./core/select.js";
export type { FrameSelect, SelectFrameOptions } from "./core/select.js";
export { stripToStaticPng } from "./core/strip.js";
export {
  classifyWebp,
  classifyWebpPrefix,
  decodeWebpFrames,
  hasWebpSignature,
  parseWebpAnimation,
} from "./core/webp.js";
export type { WebpAnimationInfo, WebpFrameControl } from "./core/webp.js";
export { FileSystemBackend } from "./storage/fs.js";
export type {
  HeadObjectResult,
  ListedObject,
  ObjectRef,
  PutObjectOptions,
  StorageBackend,
} from "./storage/port.js";
export { S3Backend } from "./storage/s3.js";
