import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import type {
  HeadObjectResult,
  ListedObject,
  ObjectRef,
  PutObjectOptions,
  StorageBackend,
} from "./port.js";
import { requireBucket } from "./port.js";

export class S3Backend implements StorageBackend {
  readonly client: S3Client;

  constructor(config: S3ClientConfig = {}) {
    this.client = new S3Client(config);
  }

  async *list(prefix: ObjectRef): AsyncIterable<ListedObject> {
    const bucket = requireBucket(prefix);
    let continuationToken: string | undefined;

    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix.key,
          ContinuationToken: continuationToken,
        }),
      );

      for (const object of response.Contents ?? []) {
        if (!object.Key) {
          continue;
        }

        yield {
          key: object.Key,
          size: object.Size ?? 0,
        };
      }

      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);
  }

  async getRange(ref: ObjectRef, start: number, end: number): Promise<Uint8Array> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: requireBucket(ref),
        Key: ref.key,
        Range: `bytes=${start}-${end}`,
      }),
    );

    return readBody(response.Body);
  }

  async get(ref: ObjectRef): Promise<Uint8Array> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: requireBucket(ref),
        Key: ref.key,
      }),
    );

    return readBody(response.Body);
  }

  async put(ref: ObjectRef, body: Uint8Array, options: PutObjectOptions): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: requireBucket(ref),
        Key: ref.key,
        Body: Buffer.from(body),
        ContentType: options.contentType,
        CacheControl: options.cacheControl,
        Metadata: options.metadata,
      }),
    );
  }

  async exists(ref: ObjectRef): Promise<boolean> {
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: requireBucket(ref),
          Key: ref.key,
        }),
      );
      return true;
    } catch (error) {
      if (isNotFound(error)) {
        return false;
      }
      throw error;
    }
  }

  async head(ref: ObjectRef): Promise<HeadObjectResult> {
    const response = await this.client.send(
      new HeadObjectCommand({
        Bucket: requireBucket(ref),
        Key: ref.key,
      }),
    );

    return {
      size: response.ContentLength,
      cacheControl: response.CacheControl,
    };
  }
}

async function readBody(body: unknown): Promise<Uint8Array> {
  if (!body || typeof body !== "object") {
    throw new Error("S3 response body is empty");
  }

  if ("transformToByteArray" in body && typeof body.transformToByteArray === "function") {
    return body.transformToByteArray();
  }

  if (Symbol.asyncIterator in body) {
    const chunks: Uint8Array[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  }

  throw new Error("Unsupported S3 response body type");
}

function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return candidate.name === "NotFound" || candidate.$metadata?.httpStatusCode === 404;
}
