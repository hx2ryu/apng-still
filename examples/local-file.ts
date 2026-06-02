import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { flatten } from "../src/index.js";

const [, , inputPath, outputPath = "example-output"] = process.argv;

if (!inputPath) {
  console.error("Usage: tsx examples/local-file.ts <input-animation> [output-path]");
  process.exit(1);
}

const input = await readFile(inputPath);
const result = await flatten(input, {
  strategy: "auto",
});

const finalOutputPath = path.extname(outputPath) ? outputPath : `${outputPath}${result.extension}`;

await mkdir(path.dirname(path.resolve(finalOutputPath)), { recursive: true });
await writeFile(finalOutputPath, result.output);

console.log(`Wrote ${finalOutputPath} (${result.bytesOut} bytes)`);
