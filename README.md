# anim-still

`anim-still` converts animated PNG and WebP images into static images. It works
as a CLI for local files/directories and S3 prefixes, and as an importable
TypeScript library.

APNG has a fast lossless path: animation chunks are stripped and the PNG default
image is preserved without decoding. Animated WebP does not have an equivalent
safe strip path, so it is decoded, composited, frame-selected, and re-encoded as
static WebP.

The legacy `apng-still` binary name is kept as an alias for early users, but the
package and primary CLI are now `anim-still`.

## Install

```sh
pnpm add anim-still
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
anim-still convert --source ./images --dest ./static
```

Convert an S3 prefix:

```sh
anim-still convert --source s3://my-bucket/source/ --dest s3://my-bucket/static/
```

Pick the last composited frame and annotate output names with `.f<index>`:

```sh
anim-still convert \
  --source ./images \
  --dest ./static \
  --strategy frame \
  --frame-select last
```

Inspect one file:

```sh
anim-still inspect ./images/sticker.webp
```

### `convert` flags

- `--source <uri>`: local path, `file://`, or `s3://bucket/prefix`
- `--dest <uri>`: local path, `file://`, or `s3://bucket/prefix`
- `--strategy <auto|strip|frame>`: default `auto`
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
the output format, and inserts `{frameSuffix}` before the extension in frame
mode.

## Strategies

- `auto`: APNG uses `strip`; animated WebP uses `frame`
- `strip`: removes APNG `acTL`, `fcTL`, and `fdAT` chunks without decoding;
  unsupported for WebP
- `frame`: decodes animation frames, composites them, selects one frame, then
  re-encodes it as PNG or WebP based on the input format

Frame selectors:

- `auto`: `max-delay` when delays differ, otherwise `max-coverage`
- `first`: frame `0`
- `last`: final frame
- `max-delay`: longest displayed frame; ties use higher coverage, then later index
- `middle-time`: frame containing the temporal midpoint of total duration
- `max-coverage`: most pixels with alpha above the threshold
- `max-entropy`: highest 8-bit luma Shannon entropy over visible pixels
- `index:<n>`: explicit index; negative values count from the end

Animation frames can be partial sub-rectangles. `anim-still` composites frames
before calculating coverage, entropy, or frame-selection heuristics.

## Library

```ts
import { flatten, selectFrameIndex, stripToStaticPng } from "anim-still";

const strippedApng = stripToStaticPng(apngBytes);

const result = await flatten(inputBytes, {
  strategy: "auto",
  frameSelect: "last"
});

console.log(result.format, result.frameIndex, result.output);
```

Public exports include:

- `classifyImage`, `classifyImagePrefix`
- `classifyPng`, `classifyPngPrefix`
- `classifyWebp`, `classifyWebpPrefix`
- `stripToStaticPng`
- `decodeFrames`, `decodeApngFrames`, `decodeWebpFrames`
- `computeFrameMetrics`, `computeAllFrameMetrics`
- `selectFrameIndex`
- `flatten`
- `StorageBackend`, `FileSystemBackend`, `S3Backend`

## S3 behavior

S3 credentials and region come from the standard AWS provider chain. The tool
does not prompt for, log, or persist secrets.

Outputs are written as new objects with `ContentType: image/png` or
`ContentType: image/webp`. Source objects are never modified, overwritten, or
deleted. With `--overwrite skip`, existing destination objects are skipped so
runs can be resumed.

For `--classify-mode range`, S3 classification reads only the leading bytes first
and avoids full downloads for ordinary PNG/WebP files whenever the format can be
classified from the prefix.

## Development

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Contributing

Keep runtime dependencies small and justify new ones. Core content
classification and animation compositing must stay covered by tests, and the
APNG `strip` path must remain independent of image decoding libraries.
