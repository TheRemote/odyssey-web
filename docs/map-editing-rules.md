# Map editing rules

Rules for editing the world's maps (tile fixes, stitching, filling gaps). They come from real
mistakes; follow them for every map edit, by hand or by script.

## The source is the live world

- The maps are no longer a port of the original: they are being enhanced. The **live content on
  odysseyclassic.com** (`/var/lib/odysseyclassic/sessions-content.json`) is the only source. Never
  edit from `data/game/maps` or the original files, and never "restore what the original had".
- "Match the style" means match the **current neighbouring tiles** in the live maps.
- Pull live content right before each edit (one SSH connection), record its sha256, and install
  only if live still has that sha (someone else may have edited meanwhile).

## Tile layers

| Field | Drawn | Use |
|---|---|---|
| `ground` | always | the base tile |
| `ground2` | always | an overlay from its **own sheet** (`art.overlays`): `ground2 3` is *water*, not an edge |
| `bg1` | always (frame 0) | the scenery/edge overlay to use |
| `bg2` | **animation frame 1** — alternates with `bg1` (`public/map-animation.mjs`) | only for a deliberate two-frame animation (e.g. the 209/210 orbs). A piece on `bg2` alone, or stacked on `bg1` here, **blinks** |
| `fg1` / `fg2` | over the player, same frame rule as bg | roofs, treetops |

So a tile has **one** steady scenery slot (`bg1`). If it is taken, do not stack a second piece on
`bg2`; change the shape instead (see below).

## Water edges

Edges are overlays on the **land** tile's `bg1`; its `ground` stays what it is (rock, sand, void),
and the overlay draws the water and bank over part of the tile. Choose by where the water is
(water = `ground 10`):

| Water on | Piece |
|---|---|
| two sides (inner corner) | 555 N+W · 556 N+E · 562 S+W · 563 S+E |
| one side | 3 S · 9 E · 11 W · 17 N |
| only diagonally (outer corner) | 2 SE · 4 SW · 16 NE · 18 NW |

Check the four sides first, then the diagonals. Worked out from every map (thousands of uses each);
re-derive with a scan if a new tileset is involved.

Because a piece paints water over most of its tile, **edging a tile makes the land look smaller**.
Before edging, look at what is left: a tile edged on two sides next to an unedged one leaves a
notch or a hard straight line. Where land narrows to one tile, or where a tile's `bg1` already holds
another piece (a sand corner, a path end), reshape the land/water boundary instead of forcing a
piece in.

## Things that went wrong (do not repeat)

- Laying `ground2` water over a bank to "edge" it: it replaced the ground with water.
- Putting a second piece on `bg2`: it blinked.
- Putting water under a corner piece that belongs to a different shape (the Abyss sand tip's
  22/24): the corner stuck out and its square outline showed.
- Shore pieces that draw water over the land tile (9 on a rock column) leave the top row jutting
  out unless the corner above is handled too.
- Treating a recurring texture variant (ground 723 inside 718 rock, hundreds of uses) as
  "speckles" to clean up. Count how often a tile is used before calling it a mistake.

## Checks before installing

1. Diff the edited content against the pull: only the intended maps (and records) changed.
2. Start the test server on the candidate (`.saves/work/restart.sh` with the candidate content) and
   **screenshot every edited spot**, plus the tiles around it. Compare with any screenshot the
   user sent. If it is not clearly better, do not install.
3. Install with the sha check, a backup, `install -o odyssey -g odyssey -m 600`, then
   `ls -la` the data directory: every file must still be `odyssey:odyssey`.
4. Copy the installed content to the local server (8091).

## The map-fix tools

- `tools/map_fix_live.sh pull <dir>` — the live content to work on (with its sha).
- `node tools/map_fix.mjs scan <dir> [--maps 1,203]` — numbered proposals: `edge` (land beside
  water with no edge piece, only on grounds that are usually edged and where the water does not
  already draw its bank), `hole` (a small blank pocket inside drawn tiles), `blink` (a piece alone
  on `bg2`), `neck` (land one tile wide between water: reported only).
- `uv run --with playwright python tools/map_fix_preview.py <dir> --ids …` — before/after
  screenshots of each proposal side by side in `<dir>/report.html`.
- `node tools/map_fix.mjs apply <dir> --ids 3,7` — only the numbers chosen after looking.
- `tools/map_fix_live.sh install <dir> <label>` then `local <dir>`.

In trials most proposals of each kind were **not** improvements: black squares are often
deliberate (chessboards, mazes, void floors); `bg2`-only tiles are sometimes deliberate flashing
floors (Fortress of Ice); edge pieces on beaches, snow and sand paths cut notches. So the scan finds
and previews; a person (or Claude, looking at every before/after) picks what is clearly better.

## Moving or restitching map blocks

When blocks of a stitched map move (e.g. The Wine Cellar, 203), everything that names a position
there moves too: tiles, zones, spawn areas, NPCs, edges, warps on other maps into it, step-script
names (`MAP<id>_<x>_<y>`), coordinates inside scripts, `data/game/legacy.json`, and **characters
saved there** (sessions.json and its journal — then fix their ownership).
