#!/usr/bin/env node
// Map fixes across the world (docs/map-editing-rules.md): find what looks wrong, propose a fix
// per area, and apply only the areas approved.
//
//   node tools/map_fix.mjs scan  <dir> [--maps 1,203]   proposals from <dir>/sessions-content.json
//   node tools/map_fix.mjs apply <dir> --ids 3,7,12      apply those proposals to that content
//
// <dir> holds a copy of the live content (tools/map_fix_live.sh pull). scan writes
// <dir>/proposals.json and prints a summary; apply edits <dir>/sessions-content.json through the
// server's own content store (the same checks as the inspector), so it can be installed as is.
//
// Every proposal needs approval by number after looking at tools/map_fix_preview.py's report: in
// trials only some proposals of each kind were improvements (see docs/map-editing-rules.md).
//
// What it looks for:
//   edge   land beside water (ground 10) with no water-edge piece: the piece by the rules (bg1)
//   hole   a tile with no graphic at all, amid drawn tiles: the ground most common around it
//   blink  a scenery piece on bg2 (an animation frame) with nothing on bg1: moved to bg1 - for
//          review only (some are animations on purpose); never applied by --ids all
//   gap    a 12x12 block never filled, beside drawn tiles: the nearest tile's ground
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from '../server.mjs';
import {packMap} from '../public/world-map.mjs';
import {applyProposal, scanMaps} from '../game/editor/map-fix.mjs';

const [mode, dirArg, ...rest] = process.argv.slice(2);
if (!['scan', 'apply'].includes(mode) || !dirArg) {
  console.error('usage: map_fix.mjs scan|apply <dir> [--maps 1,2] [--ids 1,2|all]');
  process.exit(2);
}
const dir = path.resolve(dirArg);
const opt = name => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : null;
};
const server = await createServer({
  joinGame: false,
  saveFile: path.join(dir, 'sessions.json'),
  exposeInternals: true,
});
const {maps, saveContent} = server.internals;

if (mode === 'scan') {
  const only = opt('maps') ? new Set(opt('maps').split(',').map(Number)) : null;
  const proposals = scanMaps(maps, {only});
  fs.writeFileSync(path.join(dir, 'proposals.json'), JSON.stringify(proposals, null, 1));
  const count = k => proposals.filter(p => p.kind === k);
  for (const k of ['gap', 'rogue', 'black', 'rock', 'under', 'stair', 'hole', 'edge', 'blink'])
    console.log(
      `${k.padEnd(5)} ${String(count(k).length).padStart(4)} areas, ${count(k).reduce((n, p) => n + p.tiles.length, 0)} tiles`,
    );
  console.log(`wrote ${path.join(dir, 'proposals.json')}`);
}

if (mode === 'apply') {
  const proposals = JSON.parse(fs.readFileSync(path.join(dir, 'proposals.json'), 'utf8'));
  const ids = opt('ids');
  if (!ids) throw new Error('--ids required (numbers from proposals.json, or "all")');
  const chosen = proposals.filter(
    p => p.fixable && (ids === 'all' ? !p.review : ids.split(',').map(Number).includes(p.id)),
  );
  const byMap = new Map();
  for (const p of chosen) byMap.set(p.map, [...(byMap.get(p.map) ?? []), p]);
  let done = 0;
  for (const [id, list] of byMap) {
    let m = maps.get(id);
    for (const p of list) {
      // Only where the tiles are still as scanned (the map may have changed since).
      const next = applyProposal(m, p);
      if (!next) console.log(`skipped #${p.id} on map ${id} (changed since the scan)`);
      else {
        m = next;
        done++;
      }
    }
    console.log(`map ${id}:`, saveContent('maps', id, packMap(m)).applied);
  }
  console.log(`applied ${done} of ${chosen.length} areas`);
  await new Promise(r => setTimeout(r, 2500));
}
process.exit(0);
