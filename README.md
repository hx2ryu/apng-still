# apng-still

`apng-still` converts animated PNG files into static PNG images. It works as a
CLI for local files/directories and S3 prefixes, and as an importable TypeScript
library.

The default conversion is lossless chunk stripping: APNG animation chunks are
removed and the PNG default image is preserved without decoding. When a specific
animation frame is needed, the frame strategy decodes and composites all frames
before measuring or selecting a frame.

## Install

```sh
pnpm add apng-still
```

For CLI use from this repository:

```sh
pnpm install
pnpm build
node dist/cli/index.js --help
```

## CLI

Convert a local directory:

```sh
apng-still convert --source ./images --dest ./static
```

Convert an S3 prefix:

```sh
apng-still convert --source s3://my-bucket/source/ --dest s3://my-bucket/static/
```

Pick the last composited frame and annotate output names with `.f<index>`:

```sh
apng-still convert \
  --source ./images \
  --dest ./static \
  --strategy frame \
  --frame-select last
```

Inspect one file:

```sh
apng-still inspect ./images/sticker.png
```

### `convert` flags

- `--source <uri>`: local path, `file://`, or `s3://bucket/prefix`
- `--dest <uri>`: local path, `file://`, or `s3://bucket/prefix`
- `--strategy <strip|frame>`: default `strip`
- `--frame-select <selector>`: default `auto`
- `--alpha-threshold <0-255>`: default `16`
- `--concurrency <int>`: default `16`
- `--classify-mode <range|full>`: default `range` for S3; local paths use `full`
- `--include <glob>`: repeatable include filter
- `--exclude <glob>`: repeatable exclude filter
- `--overwrite <skip|overwrite>`: default `skip`
- `--annotate-frame / --no-annotate-frame`: frame suffix control
- `--name-template <tpl>`: tokens `{dir}`, `{name}`, `{strategy}`, `{frame}`, `{frameSuffix}`
- `--max-retries <int>`: default `5`
- `--report <path>`: write a JSON run report
- `--dry-run`: classify and plan without writes
- `--log-level <silent|info|debug>`: default `info`

Default naming preserves the source-relative key, normalizes the extension to
`.png`, and inserts `{frameSuffix}` before the extension in frame mode.

## Strategies

- `strip`: removes `acTL`, `fcTL`, and `fdAT` chunks. It never uses an image
  decoder and keeps all other PNG chunks as-is.
- `frame`: decodes APNG frames with `upng-js`, uses fully composited RGBA frames,
  selects one frame, then re-encodes it with `sharp`.

Frame selectors:

- `auto`: `max-delay` when delays differ, otherwise `max-coverage`
- `first`: frame `0`
- `last`: final frame
- `max-delay`: longest displayed frame; ties use higher coverage, then later index
- `middle-time`: frame containing the temporal midpoint of total duration
- `max-coverage`: most pixels with alpha above the threshold
- `max-entropy`: highest 8-bit luma Shannon entropy over visible pixels
- `index:<n>`: explicit index; negative values count from the end

APNG frames can be partial sub-rectangles. `apng-still` always composites frames
before calculating coverage, entropy, or frame-selection heuristics.

## Library

```ts
import { flatten, selectFrameIndex, stripToStaticPng } from "apng-still";

const stripped = stripToStaticPng(inputBytes);

const result = await flatten(inputBytes, {
  strategy: "frame",
  frameSelect: "last"
});

console.log(result.frameIndex, result.output);
```

Public exports include:

- `classifyPng`, `classifyPngPrefix`
- `stripToStaticPng`
- `decodeFrames`
- `computeFrameMetrics`, `computeAllFrameMetrics`
- `selectFrameIndex`
- `flatten`
- `StorageBackend`, `FileSystemBackend`, `S3Backend`

## S3 behavior

S3 credentials and region come from the standard AWS provider chain. The tool
does not prompt for, log, or persist secrets.

Outputs are written as new objects with `ContentType: image/png`. Source objects
are never modified, overwritten, or deleted. With `--overwrite skip`, existing
destination objects are skipped so runs can be resumed.

For `--classify-mode range`, S3 classification reads only the leading bytes first
and avoids full downloads for ordinary PNGs whenever the first `IDAT` chunk is
seen before `acTL`.

## Development

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Contributing

Keep runtime dependencies small and justify new ones. Core PNG/APNG byte logic
must stay covered by tests, and the `strip` path must remain independent of image
decoding libraries.
