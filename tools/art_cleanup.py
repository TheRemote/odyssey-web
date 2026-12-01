"""Find (and with --fix, clean up) stray pixels in the art sheets drawn with black as the
transparent colour (the original's colour key): tiles, sprites, objects, effects, atts.

Two kinds:
  specks  - groups of 1-3 dark pixels (brightest channel <= 80) floating in the transparent
            background of a 32x32 cell, attached to nothing: they show as dark dots.
            --fix makes them pure black (transparent).
  holes   - for the attribute icons: pure-black pixels enclosed by the icon's drawing (letter
            outlines) are see-through. --fix makes them RGB 10,10,10 (looks black, draws solid).
  floating- (--floating) a single dark pixel alone in its 5x5 neighbourhood: --fix makes it
            transparent, except in sprites that scatter specks on purpose (FLOATING_KEEP).
  pinholes- (--pinholes) a lone black pixel or pair inside a drawing, every pixel around it
            coloured and no other black within 2 px. Filled in sprites and objects (a speck of
            ground showing through a robe or a blade); left in tiles (gaps in foliage and flower
            beds look right with grass behind them) and effects (hollow sparks).

Needs numpy and Pillow:  python3 tools/art_cleanup.py [--fix] [--sample DIR] [--sheets atts,objects]

Specks are only safe to remove where art has no deliberate stray pixels: the tiles (dithered
path edges, speckled shadows), sprites (dithered halos, ragged ghosts) and effects (sparks,
dust) use them on purpose, so the default --fix covers atts and objects only.
"""
import sys
import numpy as np
from PIL import Image

SHEETS = ['tiles', 'sprites', 'objects', 'effects', 'atts']
CELL = 32


def specks(A):
    """Isolated dark groups of <= 3 non-black pixels inside one cell."""
    H, W, _ = A.shape
    nonblack = A.sum(axis=2) > 0
    seen = np.zeros_like(nonblack)
    out = []
    for y0, x0 in zip(*np.nonzero(nonblack)):
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]
        seen[y0, x0] = True
        pts = []
        big = False
        while stack:
            y, x = stack.pop()
            pts.append((y, x))
            if len(pts) > 3:
                big = True
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if (0 <= ny < H and 0 <= nx < W and ny // CELL == y0 // CELL and nx // CELL == x0 // CELL
                            and nonblack[ny, nx] and not seen[ny, nx]):
                        seen[ny, nx] = True
                        stack.append((ny, nx))
        if not big and max(int(A[p].max()) for p in pts) <= 80:
            out.extend(pts)
    return out


def enclosed_black(A):
    """Pure-black pixels of each cell not reachable (4-connected, through black) from its edge."""
    H, W, _ = A.shape
    black = A.sum(axis=2) == 0
    out = []
    for cy in range(0, H, CELL):
        for cx in range(0, W, CELL):
            b = black[cy:cy + CELL, cx:cx + CELL]
            if not b.any() or b.all():
                continue
            seen = np.zeros_like(b)
            stack = [(y, x) for y in range(CELL) for x in (0, CELL - 1) if b[y, x]]
            stack += [(y, x) for x in range(CELL) for y in (0, CELL - 1) if b[y, x]]
            for p in stack:
                seen[p] = True
            while stack:
                y, x = stack.pop()
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < CELL and 0 <= nx < CELL and b[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            for y, x in zip(*np.nonzero(b & ~seen)):
                out.append((cy + y, cx + x))
    return out


def lone_holes(A):
    """High-confidence pinholes: a pure-black group of 1-2 pixels (8-connected) inside one cell,
    every pixel around it coloured, and no other black pixel within 2 px of it (so dithering,
    checkerboard shading and outlines are never touched). Filled with RGB 10,10,10 they still
    look black, but the ground no longer shows through."""
    H, W, _ = A.shape
    black = A.sum(axis=2) == 0
    seen = np.zeros_like(black)
    out = []
    for y0, x0 in zip(*np.nonzero(black)):
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]
        seen[y0, x0] = True
        group = []
        while stack:
            y, x = stack.pop()
            group.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if (0 <= ny < H and 0 <= nx < W and ny // CELL == y0 // CELL and nx // CELL == x0 // CELL
                            and black[ny, nx] and not seen[ny, nx]):
                        seen[ny, nx] = True
                        stack.append((ny, nx))
        if len(group) > 2:
            continue
        cy, cx = y0 // CELL * CELL, x0 // CELL * CELL
        ok = True
        members = set(group)
        for y, x in group:
            if y - cy < 2 or y - cy > CELL - 3 or x - cx < 2 or x - cx > CELL - 3:
                ok = False  # too near the cell edge to know what surrounds it
                break
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    if (y + dy, x + dx) not in members and black[y + dy, x + dx]:
                        ok = False
        if ok:
            out.extend(group)
    return out


# Sprites whose art scatters dark pixels on purpose (reviewed by eye): the ragged Shadow Viexese,
# the scarecrow's straw, the crumbling stone figure and the dotted outline sprite.
FLOATING_KEEP = {'sprites': {129, 150, 277, 278}}


def floating_dark(A, name):
    """--floating: a single dark pixel (brightest channel <= 80) with nothing else within 2 px in
    its cell: a speck past a lizard's tail, under a character's feet, or a pixel cut off from
    the next frame at the cell's edge. It shows as a black dot that moves with the sprite."""
    H, W, _ = A.shape
    nonblack = A.sum(axis=2) > 0
    keep = FLOATING_KEEP.get(name, set())
    out = []
    for y, x in zip(*np.nonzero(nonblack)):
        if (y // CELL * (W // CELL) + x // CELL + 1 if name != 'sprites' else y // CELL + 1) in keep:
            continue
        cy, cx = y // CELL * CELL, x // CELL * CELL
        window = nonblack[max(cy, y - 2):min(cy + CELL, y + 3), max(cx, x - 2):min(cx + CELL, x + 3)]
        if window.sum() == 1 and A[y, x].max() <= 80:
            out.append((y, x))
    return out


def main():
    fix = '--fix' in sys.argv
    sheets = sys.argv[sys.argv.index('--sheets') + 1].split(',') if '--sheets' in sys.argv else (['atts', 'objects'] if fix else SHEETS)
    sample = sys.argv[sys.argv.index('--sample') + 1] if '--sample' in sys.argv else None
    for name in sheets:
        path = f'assets/{name}_rsc.png'
        im = Image.open(path)
        A = np.array(im.convert('RGB'))
        found = floating_dark(A, name) if '--floating' in sys.argv else specks(A)
        holes = enclosed_black(A) if name == 'atts' else (lone_holes(A) if '--pinholes' in sys.argv else [])
        cells = {(y // CELL, x // CELL) for y, x in found + holes}
        print(f'{name}: {len(found)} speck pixels, {len(holes)} hole pixels, in {len(cells)} cells')
        if sample and (found or holes):
            # Up to 40 affected cells, each shown before (left) and after (right) on grey.
            grey = np.array([70, 74, 96], dtype=np.uint8)
            mark = np.zeros(A.shape[:2], dtype=bool)
            for p in found + holes:
                mark[p] = True
            tiles = []
            for cy, cx in sorted(cells)[:40]:
                cell = A[cy * CELL:(cy + 1) * CELL, cx * CELL:(cx + 1) * CELL]
                m = mark[cy * CELL:(cy + 1) * CELL, cx * CELL:(cx + 1) * CELL]
                before = np.where((cell.sum(axis=2) == 0)[..., None], grey, cell).copy()
                before[m] = [255, 0, 255]
                after = cell.copy()
                for y, x in zip(*np.nonzero(m)):
                    after[y, x] = [10, 10, 10] if cell[y, x].sum() == 0 else [0, 0, 0]
                after = np.where((after.sum(axis=2) == 0)[..., None], grey, after)
                tiles.append(np.hstack([before, np.full((CELL, 2, 3), 255, np.uint8), after]))
            cols = 8
            rows = [np.hstack(tiles[i:i + cols] + [np.zeros((CELL, (2 * CELL + 2), 3), np.uint8)] * (cols - len(tiles[i:i + cols])))
                    for i in range(0, len(tiles), cols)]
            grid = np.vstack(rows)
            Image.fromarray(grid).resize((grid.shape[1] * 3, grid.shape[0] * 3), Image.NEAREST).save(f'{sample}/strays-{name}.png')
        if fix and (found or holes):
            for p in found:
                A[p] = 0
            for p in holes:
                A[p] = 10
            out = Image.fromarray(A)
            if im.mode == 'RGBA':
                out = out.convert('RGBA')
            out.save(path, optimize=True)


if __name__ == '__main__':
    main()
