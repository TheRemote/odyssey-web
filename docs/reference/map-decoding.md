# Odyssey map decoding

## Verified result

The database contains **1520 Maps rows**, IDs 1–2151 with gaps, not 50 maps.
Every row exported with its actual `Number`; every single-page Memo's
length matched its OLE row extent. All 1520 decompress to exactly 2677 bytes
and pass zlib's checksum. JSON numeric fields round-trip byte-for-byte to
the decompressed binary maps.

## Root cause

`Maps.Data` is a **Memo text** field holding a VB6 binary string. Jet stores
it as UTF-16LE, with Windows-1252 mappings. Reverse those mappings to restore
one byte per character. Undefined CP1252 C1 characters must retain their
original byte values (Python's strict CP1252 encoder otherwise rejects them).

Example, actual map **1**, City of Crendale:

- Memo starts `75 00 0a 00 00 00 00 00 78 00 53 01 8d 00 13 20`.
- Recovered byte stream starts `75 0a 00 00 78 9c 8d 96`.
- `53 01` represents Unicode U+0153 (`œ`), i.e. original byte `9c`.
- `13 20` represents Unicode U+2013 (en dash), i.e. byte `96`.
- Four-byte little-endian length = 2677, followed by ordinary zlib.
- No XOR or custom deflate decoder is needed.

The numeric fields **inside** the decompressed map are BIG-endian, per
`Server/modServer.bas` DoubleChar/QuadChar and LoadMap. Only the compression
length prefix is little-endian. Full layout is implemented in
`tools/decode_maps.py` (85-byte header + 144 × 18-byte tiles, Y outer/X inner).

`DirectXClient/modProcess.bas:628` routes opcode 21 to ProcessReceivedMap
(line 2516), which decompresses directly. EncryptDataString is used **after**
decompression for the local client cache, then reversed by LoadMapFromCache.
It is not a database/network decode step.

## Files

- `data/source/maps/`: correctly extracted UTF-16 memo objects, with manifest and actual IDs.
- `data/source/decoded-maps/map_NNNN.bin`: decompressed 2677-byte maps (not kept in git: the
  decoder writes them when given the third argument).
- `data/source/game/maps/map_NNNN.json`: named fields, 144 tiles, all six tile layers and attributes (the original 12x12 maps).
- `data/source/game/maps/index.json`: map ID/name/exits/SHA256 catalog.
- `data/game/maps/`: the world maps the server loads, stitched from the original maps by
  `node tools/stitch_world.mjs` (see [the world merge](../world-merge.md)).
- `data/source/decoded-maps/validation.json`: unresolved exit references preserved from source.
- `data/source/decoded-maps/crendale-preview.png`: actual maps 1 and 2 rendered from the extracted tile sheet.
- `tests/fixtures/crendale.memo`: real 1548-byte regression fixture.

**Do not use the old `maps/` directory.** Earlier extraction dropped four
bytes, mislabeled the first map as 0, and shifted subsequent IDs because
Number was bound only after fetching. Kept untouched for reference.
`data/source/tables/Maps.csv` and `Maps.json` are also the older truncated exports.

## Rebuild

From the project root:

```sh
mkdir -p data/source/maps data/source/game/maps data/source/decoded-maps
cc -Wall -Wextra tools/extract_maps.c \
  -I$HOME/.local/mdb/extract/usr/include \
  $(pkg-config --cflags --libs glib-2.0) \
  -L$HOME/.local/mdb/extract/usr/lib/x86_64-linux-gnu \
  -Wl,-rpath,$HOME/.local/mdb/extract/usr/lib/x86_64-linux-gnu \
  -lmdb -o tools/extract_maps
tools/extract_maps originalsource/OdysseyClassic-master/Server/server.dat data/source/maps
python tools/decode_maps.py data/source/maps data/source/game/maps data/source/decoded-maps
python -m unittest discover -s tests/maps -v
node tools/stitch_world.mjs   # rebuild the world maps, legacy.json and the converted scripts
```

The exporter opens the source read-only and fails on duplicate IDs,
unsupported memo storage modes, length mismatch, or table-count mismatch.
It uses mdb_find_pg_row to copy the **entire** single-page memo, avoiding
the prior OLE reader's four-byte truncation.

## Remaining issues

37 exit references point to map IDs absent from this database. These values
are preserved exactly, not guessed or repaired. See validation.json for
which maps/directions. Decompression and byte-level parsing are verified;
this does not mean every original gameplay reference is semantically valid.
The JSON is ready for web-port integration; this work does not implement
the playable browser client.
