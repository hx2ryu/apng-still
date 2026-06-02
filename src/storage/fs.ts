import { constants, createReadStream } from "node:fs";
import { access, mkdir, open, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ListedObject, ObjectRef, PutObjectOptions, StorageBackend } from "./port.js";

export class FileSystemBackend implements StorageBackend {
  async *list(prefix: ObjectRef): AsyncIterable<ListedObject> {
    const root = path.resolve(prefix.key);
    const stats = await stat(root);

    if (stats.isFile()) {
      yield { key: root, size: stats.size };
      return;
    }

    if (!stats.isDirectory()) {
      throw new Error(`Source path is neither a file nor a directory: ${root}`);
    }

    yield* walkDirectory(root);
  }

  async getRange(ref: ObjectRef, start: number, end: number): Promise<Uint8Array> {
    const file = await open(path.resolve(ref.key), "r");
    try {
      const length = Math.max(0, end - start + 1);
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await file.read(buffer, 0, length, start);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  }

  async get(ref: ObjectRef): Promise<Uint8Array> {
    const chunks: Buffer[] = [];

    await new Promise<void>((resolve, reject) => {
      createReadStream(path.resolve(ref.key))
        .on("data", (chunk: string | Buffer) =>
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk),
        )
        .on("error", reject)
        .on("end", resolve);
    });

    return Buffer.concat(chunks);
  }

  async put(ref: ObjectRef, body: Uint8Array, _options: PutObjectOptions): Promise<void> {
    const outputPath = path.resolve(ref.key);
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, body);
  }

  async exists(ref: ObjectRef): Promise<boolean> {
    try {
      await access(path.resolve(ref.key), constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  async head(ref: ObjectRef): Promise<{ size?: number }> {
    const stats = await stat(path.resolve(ref.key));
    return { size: stats.size };
  }
}

async function* walkDirectory(directory: string): AsyncIterable<ListedObject> {
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      yield* walkDirectory(absolutePath);
      continue;
    }

    if (entry.isFile()) {
      const stats = await stat(absolutePath);
      yield { key: absolutePath, size: stats.size };
    }
  }
}
