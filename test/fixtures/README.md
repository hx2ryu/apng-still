# Fixtures

The test suite generates tiny PNG/APNG/WebP byte fixtures in
`test/helpers/png-fixtures.ts`.

They are real PNG/APNG byte streams built from PNG chunks:

- PNG signature
- `IHDR`
- `acTL` / `fcTL` / `fdAT` for APNG cases
- zlib-compressed `IDAT` image data
- valid CRC32 for every chunk
- `IEND`

The partial-frame APNG fixture is a 3x2 canvas where frame 0 draws one red pixel
and frame 1 is an optimized 1x1 blue `fdAT` sub-rectangle at offset `(2, 1)`.
That fixture verifies that frame analysis runs on fully composited frames.

The animated WebP fixture is generated with `sharp` as two frames with explicit
delays. Tests parse the resulting `ANMF` frame controls and verify decoded RGBA
frames according to the actual blend/dispose metadata produced by libwebp.
