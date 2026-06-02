export interface ObjectRef {
  bucket?: string;
  key: string;
}

export interface ListedObject {
  key: string;
  size: number;
}

export interface PutObjectOptions {
  contentType: string;
  cacheControl?: string;
  metadata?: Record<string, string>;
}

export interface HeadObjectResult {
  size?: number;
  cacheControl?: string;
}

export interface StorageBackend {
  list(prefix: ObjectRef): AsyncIterable<ListedObject>;
  getRange(ref: ObjectRef, start: number, end: number): Promise<Uint8Array>;
  get(ref: ObjectRef): Promise<Uint8Array>;
  put(ref: ObjectRef, body: Uint8Array, options: PutObjectOptions): Promise<void>;
  exists(ref: ObjectRef): Promise<boolean>;
  head?(ref: ObjectRef): Promise<HeadObjectResult>;
}

export function requireBucket(ref: ObjectRef): string {
  if (!ref.bucket) {
    throw new Error(`Missing bucket for object key: ${ref.key}`);
  }

  return ref.bucket;
}
