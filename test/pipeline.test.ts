import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/pipeline/run.js";
import type {
  ListedObject,
  ObjectRef,
  PutObjectOptions,
  StorageBackend,
} from "../src/storage/port.js";
import {
  createAnimatedWebpFixture,
  createPartialFrameApngFixture,
  createPngFixture,
  createStaticWebpFixture,
} from "./helpers/png-fixtures.js";

class InMemoryStorageBackend implements StorageBackend {
  readonly objects = new Map<string, Uint8Array>();
  readonly puts: Array<{ key: string; body: Uint8Array; options: PutObjectOptions }> = [];
  readonly fullGets: string[] = [];
  readonly rangeGets: string[] = [];

  constructor(initialObjects: Record<string, Uint8Array> = {}) {
    for (const [key, value] of Object.entries(initialObjects)) {
      this.objects.set(key, value);
    }
  }

  async *list(prefix: ObjectRef): AsyncIterable<ListedObject> {
    for (const [key, value] of this.objects) {
      if (key.startsWith(prefix.key)) {
        yield { key, size: value.length };
      }
    }
  }

  async getRange(ref: ObjectRef, start: number, end: number): Promise<Uint8Array> {
    this.rangeGets.push(ref.key);
    const object = this.requireObject(ref.key);
    return object.subarray(start, Math.min(end + 1, object.length));
  }

  async get(ref: ObjectRef): Promise<Uint8Array> {
    this.fullGets.push(ref.key);
    return this.requireObject(ref.key);
  }

  async put(ref: ObjectRef, body: Uint8Array, options: PutObjectOptions): Promise<void> {
    this.puts.push({ key: ref.key, body, options });
    this.objects.set(ref.key, body);
  }

  async exists(ref: ObjectRef): Promise<boolean> {
    return this.objects.has(ref.key);
  }

  private requireObject(key: string): Uint8Array {
    const object = this.objects.get(key);
    if (!object) {
      throw new Error(`Missing object: ${key}`);
    }

    return object;
  }
}

describe("runPipeline", () => {
  it("converts APNGs, skips ordinary PNGs, and avoids full reads for ordinary PNGs", async () => {
    const apng = createPartialFrameApngFixture().bytes;
    const png = createPngFixture().bytes;
    const storage = new InMemoryStorageBackend({
      "src/animated.png": apng,
      "src/plain.png": png,
    });

    const report = await runPipeline({
      sourceBackend: storage,
      destBackend: storage,
      source: { key: "src/" },
      dest: { key: "dest/" },
      strategy: "strip",
      classifyMode: "range",
    });

    expect(report.summary.converted).toBe(1);
    expect(report.summary.skipped).toBe(1);
    expect(storage.objects.get("src/animated.png")).toBe(apng);
    expect(storage.objects.get("src/plain.png")).toBe(png);
    expect(storage.objects.has("dest/animated.png")).toBe(true);
    expect(storage.puts[0]!.options.contentType).toBe("image/png");
    expect(storage.fullGets).toEqual(["src/animated.png"]);
    expect(storage.fullGets).not.toContain("src/plain.png");
  });

  it("honors overwrite skip for existing outputs", async () => {
    const apng = createPartialFrameApngFixture().bytes;
    const existing = Uint8Array.from([1, 2, 3]);
    const storage = new InMemoryStorageBackend({
      "src/animated.png": apng,
      "dest/animated.png": existing,
    });

    const report = await runPipeline({
      sourceBackend: storage,
      destBackend: storage,
      source: { key: "src/" },
      dest: { key: "dest/" },
      strategy: "strip",
      overwrite: "skip",
    });

    expect(report.summary.skipped).toBe(1);
    expect(storage.objects.get("dest/animated.png")).toBe(existing);
    expect(storage.puts).toHaveLength(0);
    expect(storage.fullGets).toHaveLength(0);
  });

  it("honors dry-run by writing nothing", async () => {
    const storage = new InMemoryStorageBackend({
      "src/animated.png": createPartialFrameApngFixture().bytes,
    });

    const report = await runPipeline({
      sourceBackend: storage,
      destBackend: storage,
      source: { key: "src/" },
      dest: { key: "dest/" },
      strategy: "frame",
      dryRun: true,
    });

    expect(report.summary.planned).toBe(1);
    expect(storage.puts).toHaveLength(0);
    expect([...storage.objects.keys()]).toEqual(["src/animated.png"]);
  });

  it("names frame outputs with the selected frame suffix", async () => {
    const storage = new InMemoryStorageBackend({
      "src/nested/animated.png": createPartialFrameApngFixture().bytes,
    });

    const report = await runPipeline({
      sourceBackend: storage,
      destBackend: storage,
      source: { key: "src/" },
      dest: { key: "dest/" },
      strategy: "frame",
      frameSelect: "last",
    });

    expect(report.objects[0]!.frameIndex).toBe(1);
    expect(storage.objects.has("dest/nested/animated.f1.png")).toBe(true);
  });

  it("converts animated WebP to static WebP with the correct content type", async () => {
    const animatedWebp = (await createAnimatedWebpFixture()).bytes;
    const staticWebp = (await createStaticWebpFixture()).bytes;
    const storage = new InMemoryStorageBackend({
      "src/animated.webp": animatedWebp,
      "src/static.webp": staticWebp,
    });

    const report = await runPipeline({
      sourceBackend: storage,
      destBackend: storage,
      source: { key: "src/" },
      dest: { key: "dest/" },
      strategy: "auto",
      frameSelect: "last",
    });

    expect(report.summary.converted).toBe(1);
    expect(report.summary.skipped).toBe(1);
    expect(report.summary.animatedWebp).toBe(1);
    expect(report.summary.webp).toBe(1);
    expect(report.objects.find((object) => object.classified === "animated-webp")?.format).toBe(
      "webp",
    );
    expect(storage.objects.has("dest/animated.f1.webp")).toBe(true);
    expect(storage.puts[0]!.options.contentType).toBe("image/webp");
  });
});
