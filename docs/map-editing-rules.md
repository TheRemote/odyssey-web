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
| `ground2` | always, under `bg1` | a **second steady overlay** — the same pieces as `bg1` (black clear), drawn first |
| `bg1` | always (frame 0) | the scenery/edge overlay to use |
| `bg2` | **animation frame 1** — alternates with `bg1` (`public/map-animation.mjs`) | only for a deliberate two-frame animation (e.g. the 209/210 orbs). A piece on `bg2` alone, or stacked on `bg1` here, **blinks** |
| `fg1` / `fg2` | over the player, same frame rule as bg | roofs, treetops |

So a tile has **two** steady overlay slots: `ground2` (lower) and `bg1` (upper). Two pieces that
must both show go one in each. `bg2` is never a third slot: the renderer draws `bg1` *or* `bg2`
(`public/map-animation.mjs`, `public/client/viewport.mjs` drawBlockTiles), so anything on `bg2`
alternates with `bg1`.

### Stacking pieces (as the Mouth of the Abyss was finished by hand)

- **Where two edges meet on one tile**, put one on `ground2` and the other on `bg1`, over the
  ground that should show through their clear parts. The Abyss's sand tip corners (51, 6) and
  (56, 6): `ground 0` (the void, black behind) + `ground2 23` (the sand-against-void jagged edge)
  + `bg1 4` / `bg1 2` (the shore corner, land N+E / N+W). The sand edge and the shore join
  smoothly instead of one replacing the other.
- **On an animated tile** (bg1/bg2 = the two frames of something, like the 209/210 orbs), a
  steady piece goes on `ground2`, never on `bg1` or `bg2`: replacing a frame makes the animated
  thing blink off every other frame (the Abyss orbs at (50, 6) and (57, 6) did, with the shore
  corner on bg1 and the orb on bg2 alone).
- **Or move the decoration off the edge.** Where an animated decoration sits on a tile the outline
  needs, move it to a plain tile nearby and give the edge tile its piece: the Abyss orbs went from
  (50, 6) / (57, 6) down to (50, 7) / (57, 7) (plain water), leaving the shore corners 562 / 563
  alone on bg1. **Move its attributes with it** — the orbs' light (attribute 19, `[100, 0, 1, 0]`)
  went to the new tiles, and the old ones became plain blocked water.
- **Corner pieces complete the outline**: wherever the outline turns, the inner/outer corner piece
  (2/4/16/18, 555/556/562/563) goes on that tile, stacked with whatever else it needs, so the
  bank is unbroken from side to side.

## Water edges

The edge pieces are **water with a bank on one side** (measured from `assets/tiles_rsc.png`):
whatever tile carries one is drawn as the shoreline — water — with its bank facing the land. Put the
piece (on `bg1`) on the tile that should be the shoreline, chosen by **where the land is**:

| Land is | Piece |
|---|---|
| on one side | 3 N · 17 S · 9 W · 11 E |
| on two sides (outer corner of the water) | 2 N+W · 4 N+E · 16 S+W · 18 S+E |
| only at a diagonal (inner corner) | 555 SE · 556 SW · 562 NE · 563 NW |

The tile's `ground` hardly shows under the piece (black pixels are transparent; on void, black
shows through at the bank). So an edge piece **moves the shore one tile into the land**: the land
ends where the pieces begin. Lay out the land first (which tiles are land), then put pieces on the
ring of tiles around it. Never put a piece on a tile that should look like land.

**The ground under a shore piece is the land's ground** (sand under a beach's shore pieces, rock
under a rock shore's): the piece draws the water, and its clear parts are the land's side. With
water ground under it, blue bleeds through the corner — many beaches had that.

**Each tileset has its own edges; never put the water-bank set on another one.**
- *Mountain / cliff against water*: the cliff meets the water directly — the cliff-shore pieces
  (743 / 732 on the diagonal) sit on the **water** tiles, the cliff tiles carry nothing. That is
  correct as it is (The Crags' stepped shore).
- *Ice against water*: ice (770) uses its own pieces on **ground2** — 790 on ice with water to the
  east, 758 on water with ice to the north, and its own corners. Fix ice edges by completing that
  set where it is missing, not by laying water-bank pieces over the ice.
- When unsure which set a shore uses, look at the same shore where it is drawn right and copy it.

Sand-against-void uses other pieces: 23 sand with a jagged void edge on top, 22 / 24 its left /
right ends. Render a piece before using it if unsure:
`assets/tiles_rsc.png`, tile v at x = ((v-1) % 7)·32, y = floor((v-1) / 7)·32.

Check the whole outline before installing: a corner piece where the outline turns, and the side
pieces continuing from it (the Mouth of the Abyss went wrong three times by fixing single tiles: the
sand's banks started a row late, the void's water turned the corner a row early).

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

## Staircases are defects

There are no natural staircases. A shore or wall drawn as a staircase (the same corner piece
repeating diagonally, a step per row) is a problem to reshape — never a pattern to copy or
produce. (The scan reports them as `stair`.)

## Blocks never filled

A stitched map can have 12x12 blocks that were never filled (pure black beside drawn tiles).
Fill the **whole connected region by continuing what is drawn, straight**:
- each tile copies the drawn tile straight across from the nearest side that real lines cross
  (a tile that differs along the side and repeats behind itself: a shore, a wall's face) — never
  grown from every side at once, which meets in staircases;
- copy only tiles that repeat (a shore's rounded end, a lone tree are not stretched into rows);
- random texture variants (several grounds of one sea or rock) and decorations are not lines;
- continue from **one side for the whole region**: the side drawn lines (a shore, a cliff face, a
  wall) cross most; every tile copies straight from it, and another side only where it has nothing
  drawn. Each tile taking its nearest side switched sides along a diagonal — a staircase (The
  Crags' sea);
- not on maps drawn with black void between rooms (10% or more of their tiles void: dungeons, the
  Library) — the blank blocks there are void too;
- the cliff-overhang rule below never applies to water-bank pieces: it copied a coast's rounded
  end down the whole coast;
- never continue along a diagonal: a diagonal drawn at the gap's edge is ended, and the fill
  carries on straight (the Crags block at (60, 60));
- an edge piece whose bank faces across the fill (land beside it, not behind it) carries on
  straight with all its layers — the cliff overhang (water + fg 740) stacks up a vertical cliff
  face (The Crags' sea at (35, 0–23)); shore pieces are not added over it;
- then edge the new boundaries (shore pieces on the water side, over the land's ground); a drawn
  shore's rounded end where the gap cut it off becomes the straight piece, so the shore runs on;
- ground texture variants are one ground (learned: grounds that lie side by side bare all over
  the world, like the grass 568/570/576/577..., are one family), and trees are never copied.

## Missing edge pieces (the scan's `edge`)

- A water-bank piece only where water touches the tile (a dry beach never gets one).
- Other pieces only on the black void (a wall closing it off), never on floors or grass: guessing
  from the ground layout put carpets in a guild hall and grass edges on a floor.
- Only where it continues what is drawn: the same piece beside it along its line; a corner piece
  only between two pieces. The corner joining a new wall to a drawn one (949 where a 945 face
  meets a 944 top, Glacial Dungeon (27, 36)) is learned from the pieces on its neighbours.
- Only **wall runs along the void, three or more long, that join a drawn edge piece or the map's
  edge at an end**, on tiles with nothing drawn (fg1 included). Everything else this scan proposed
  was noise or wrong: blocks hanging in the void, a second wall stacked on a drawn one, stubs,
  pieces on a dock, a pool cut into a beach, duplicates of walls drawn on fg1.
- Two shore defects it does find (Southern Island (1164), fixed by the user's rule):
  - **an inner corner where two drawn shores meet**: water with nothing on it, land touching only
    at a diagonal, the side pieces of both shores beside it (a 17 along the row, an 11 / 9 down the
    column) -> the inner-corner piece (555 / 556 / 562 / 563) over the land's ground;
  - **a shore broken by a bridge or decoration**: the bridge's end on water between the same side
    piece both ways (past the rest of the bridge) -> that piece on **ground2**, under the bridge
    on bg1, with the land's ground as ground (5-6, 2: grass 33, ground2 17, bg1 157).
- A map's edge does not stop a line: the tile off the map is taken to mirror the one inside.

## Stray pieces (the scan's `rogue`)

From the user's Overworld finds ((199, 165), (215-216, 168), (223, 168)):
- **Water on fg1 / fg2** (drawn over the player): taken off - only a lone tile or a pair; big
  stretches of water on fg are deliberate (wading).
- **A shore piece used as ground** (its black parts show; blue where land should be under it): the
  piece moved to bg1 over the land's ground, however long the run (The Fishing Vault's whole pool
  was ringed so: black showed all round); a decoration on its ground2 moves up to bg1 with the piece
  under it. With no land beside it: left alone (a channel drawn with a piece as its ground, The
  Virtually Impossible Task, is deliberate, its last tile included); nor where it banks on land off
  the map's edge.
- **A shore piece on fg** is the right piece on the wrong layer: moved to bg1 / ground2, not removed
  (Bridge of Doom (11, 21)). Plain water on fg is removed.
- **A straight shore piece with land on a second side too** (The Crags (36, 81): an 11 with land
  below it): the outer corner (18). Only where that land is the same ground as the bank it already
  faces and runs five tiles back, with nothing on fg over its edge - a bridge (Assault Point's
  stone one is two wide), water passing under a rail (Troll Shoppe) and the banks between streams
  are not corners.
- **Water left unedged where the shore around it is edged** (Below the Wishing Well): under a
  bridge or decoration within two tiles of a drawn shore piece, or plain water between two drawn
  shore pieces (a corner left out) - the piece the land around it calls for, on bg1 or under the
  bridge on ground2, over the land's ground. Water texture variants and water drawn as an overlay
  are water; land with a cliff's or wall's trim on it is not a bank.
- ...but only onto the ground the shore nearby banks onto: where water meets a wall directly and
  the shore beside it banks on floor or grass (Below Crendale Keep, Down the Well, the Overworld's
  harbour wall), the water runs to the wall with no bank; nor on a tile with a wall's trim drawn.
- **A corner piece stacked on the same piece toward its bank** (Gate to Babylon (1, 21) over
  (1, 22), both 4): the lower one's bank says the upper tile is land - the upper piece is stray and
  comes off, where its own bank sides are land.
- **Land touching only at one diagonal, between two drawn shore tiles**: the inner corner (the
  connector where two shores meet, Gate to Babylon (0, 22) once (1, 21) is land).
- Objects on black are found together: the scan repeats with its own fixes in place, so a row
  (Tal von Ubel) comes up as one proposal, not a tile at a time.
- A shore piece counts as shore on any layer (one left on fg is still the shore beside it), and so
  does **any piece that is mostly water** (measured: water-blue across 30%+ of the graphic,
  `game/editor/black-tiles.json` `blue`) - channel and junction pieces (5, 13, 28, 565, 364) are
  water, not land (Below Crendale Keep (31, 18)).
- **Two shores meeting at a right angle without their corner**: a side piece facing another
  shore's side piece (an 11 facing a 3) becomes the inner corner they share (562). Not side
  pieces facing water in general: those were often drawn so on purpose (ponds, waterfalls).

## Objects on black (the scan's `black`)

An object drawn on black (a rock, a barrel, a dead tree) used as a tile's **ground** shows its
black (Ancient Isle Guild Hall (7-8, 6-8)). As an overlay its black is clear: move it to bg1 (or
ground2 under a bg1) and give the tile the ground around it. Which graphics are drawn on black is
measured from the sheet (`game/editor/black-tiles.json`: the black share, and the share of the
tile's outer edge that is black). Only graphics with black around 70%+ of their edge: holes (cave
mouths, pits, wall openings) are black in the middle, framed by ground, and are drawn as ground
on purpose. Only amid ordinary ground on 3+ sides.

## Mountain edges (the scan's `rock`)

Rock edges are drawn on the tile beside the rock (learned across the world): fg1 741 where the rock
is to the west (its right side), 711 where it is to the south (its top; 710 / 712 its ends), bg1
732 (or 748) where it is to the north (its foot), fg1 740 on water with rock to the east. Rock to
the east on land is usually left bare. Bare stretches are a style too, so the scan reports only
**gaps**: a bare tile beside plain rock where the same edge is drawn on a neighbour along the rock.

(A general "gap in a line" check was tried and dropped: rows of trees and path letters read as
lines, and most changes were invisible.)

## Black void in outdoor maps

On maps under 10% void, a blank stretch of 100+ drawn tiles is filled like a block never filled
(the Overworld's edge at (0-20, 60-71), cut into the sea). Smaller black strips inside buildings
are drawn so.

## The map-fix tools

- `tools/map_fix_live.sh pull <dir>` — the live content to work on (with its sha).
- `node tools/map_fix.mjs scan <dir> [--maps 1,203]` (and the inspector's **Map fixes** tab) —
  numbered proposals: `gap` (a block never filled: the nearest tile's ground), `under` (a shore
  piece over water ground: the land's ground), `edge` (an edge tile with no piece where the same
  situation — its ground and its neighbours' — is drawn with one almost everywhere else: that
  piece, so each tileset keeps its own set), `hole` (a small blank pocket), `blink` (a piece alone
  on `bg2`).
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
