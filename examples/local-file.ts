import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { flatten } from "../src/index.js";

const [, , inputPath, outputPath = "example-output.png"] = process.argv;

if (!inputPath) {
  console.error("Usage: tsx examples/local-file.ts <input-apng> [output-png]");
  process.exit(1);
}

const input = await readFile(inputPath);
const result = await flatten(input, {
  strategy: "strip",
});

await mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
await writeFile(outputPath, result.output);

console.log(`Wrote ${outputPath} (${result.bytesOut} bytes)`);
