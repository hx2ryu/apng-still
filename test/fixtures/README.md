# Fixtures

The test suite generates tiny PNG/APNG byte fixtures in `test/helpers/png-fixtures.ts`.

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
