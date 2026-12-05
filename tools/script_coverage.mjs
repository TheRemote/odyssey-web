// Runs every original script through the live SourceCombat.runHook path with the
// parameters the original server passes, restoring the player between runs, and
// groups failures by cause. Usage: node tools/script_coverage.mjs [--json out.json] [--filter REGEX]
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createServer} from '../server.mjs';

const args = process.argv.slice(2);
const flag = n => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : null;
};
const filter = flag('--filter') ? new RegExp(flag('--filter'), 'i') : null;
// --deep: each script runs again under other player states (the objects it names in the bag,
// some equipped, a bow and arrows equipped, level 99, 1 HP, monsters on the map), so branches a
// fresh character never takes are reached too.
const deep = args.includes('--deep');
const corpus = JSON.parse(readFileSync(new URL('../data/game/scripts.json', import.meta.url), 'utf8'));
const sources = new Map(corpus.rows.map(r => [r.name.toUpperCase(), r.source]));
const tmp = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'coverage-'));
const server = await createServer({
  exposeInternals: true,
  joinGame: false,
  saveFile: path.join(tmp, 'save.json'),
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const post = async (p, b) =>
  (
    await fetch(origin + p, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(b),
    })
  ).json();
// A first player occupies slot 1 so the measured player is slot 2 (multiplayer authority).
{
  await post('/api/account', {action: 'register', username: 'occupant', password: 'coverage-pw'});
  const o = await post('/api/account', {action: 'login', username: 'occupant', password: 'coverage-pw'});
  await post('/api/character', {sessionId: o.sessionId, classId: 2});
  await post('/api/appearance', {sessionId: o.sessionId, gender: 1});
  await post('/api/identity', {sessionId: o.sessionId, name: 'Occupant'});
  fetch(`${origin}/api/events`, {headers: {'X-Session-Id': o.sessionId}})
    .then(r => r.body.getReader())
    .then(async r => {
      for (;;) {
        if ((await r.read()).done) break;
      }
    })
    .catch(() => {});
  await new Promise(r => setTimeout(r, 200));
}
await post('/api/account', {action: 'register', username: 'coverage', password: 'coverage-pw'});
const {sessionId} = await post('/api/account', {
  action: 'login',
  username: 'coverage',
  password: 'coverage-pw',
});
await post('/api/character', {sessionId, classId: 1});
await post('/api/appearance', {sessionId, gender: 0});
await post('/api/identity', {sessionId, name: 'Coverage'});
const ctl = new AbortController();
fetch(`${origin}/api/events`, {headers: {'X-Session-Id': sessionId}, signal: ctl.signal})
  .then(r => r.body.getReader())
  .then(async r => {
    for (;;) {
      if ((await r.read()).done) break;
    }
  })
  .catch(() => {});
await new Promise(r => setTimeout(r, 300));
const {combatEngine, sessions, liveRuntime} = server.internals;
clearInterval(liveRuntime.timer);
liveRuntime.timer = null; // freeze the world clock: measure scripts only
const session = sessions.get(sessionId);
const baseline = structuredClone(session);
const flagsBaseline = structuredClone(combatEngine.scriptFlags ?? {});
const others = [...sessions.values()]
  .filter(o => o !== session && o.state)
  .map(o => [o, structuredClone(o.state)]);

// Objects a script names with a literal number (GiveObj, HasObj, TakeObj, a bag slot compared
// with a number…): placed in the bag; the first of each equipment kind equipped.
const objectsById = new Map(server.internals.catalog.objects.map(o => [o.id, o]));
function named(source) {
  const ids = new Set();
  for (const m of source.matchAll(
    /(?:GiveObj|HasObj|TakeObj|SpawnObject)\s*\([^,()]*,\s*(\d+)|(?:GetPlayerInvObject|GetPlayerEquipped\w*)\s*\([^)]*\)\s*=\s*(\d+)|=\s*(\d+)\s+Then/gi,
  )) {
    const id = +(m[1] ?? m[2] ?? m[3]);
    if (objectsById.has(id)) ids.add(id);
  }
  return [...ids].slice(0, 18);
}
function fill(s, ids, {equip = true} = {}) {
  const items = (s.inventory.items = []);
  let slot = 1;
  const worn = new Set();
  for (const id of ids) {
    const o = objectsById.get(id),
      kind = o.type === 8 ? 5 : o.type;
    const wear = equip && [1, 2, 3, 4, 8].includes(o.type) && !worn.has(kind);
    if (wear) worn.add(kind);
    // Shaped as the save rules want them (bank.validItems): stacks carry value = quantity,
    // equipment durability = value.
    const stack = [6, 11].includes(o.type),
      gear = [1, 2, 3, 4, 8].includes(o.type);
    items.push({
      slot: slot++,
      objectId: id,
      quantity: stack ? 5 : 1,
      value: stack ? 5 : gear ? 100 : 0,
      equipped: wear || (o.type === 11 && false),
      durability: gear ? 100 : o.type === 10 ? null : null,
    });
  }
  return items;
}
const BOW = [...objectsById.values()].find(o => o.type === 10),
  ARROW =
    BOW &&
    [...objectsById.values()].find(
      o => o.type === 11 && [BOW.data[1], BOW.data[2], BOW.data[3]].includes(o.id),
    );
const VARIANTS = [
  ['base', () => {}],
  [
    'items',
    (s, src) => {
      fill(s, named(src));
    },
  ],
  [
    'unequipped',
    (s, src) => {
      fill(s, named(src), {equip: false});
    },
  ],
  [
    'archer',
    s => {
      if (!BOW) return;
      s.inventory.items = [
        {slot: 1, objectId: BOW.id, quantity: 1, value: 0, equipped: true, durability: null},
        ...(ARROW
          ? [{slot: 2, objectId: ARROW.id, quantity: 20, value: 20, equipped: true, durability: null}]
          : []),
      ];
    },
  ],
  [
    '1hp',
    s => {
      s.state.hp = 1;
    },
  ],
  // World flags and the player's flags set to the values the script compares them with.
  [
    'flags',
    (s, src) => {
      for (const m of src.matchAll(/GetFlag\s*\(\s*(\d+)\s*\)\s*(=|>=|>|<>)\s*(-?\d+)/gi)) {
        const i = +m[1],
          v = +m[3] + (m[2] === '>' ? 1 : m[2] === '<>' ? 1 : 0);
        if (i <= 255) combatEngine.scriptFlags[i] = v;
      }
      for (const m of src.matchAll(/GetPlayerFlag\s*\([^,]+,\s*(\d+)\s*\)\s*(=|>=|>|<>)\s*(-?\d+)/gi)) {
        const i = +m[1],
          v = +m[3] + (m[2] === '>' ? 1 : m[2] === '<>' ? 1 : 0);
        if (i <= 1000 && v !== 0) (s.flags ??= {})[i] = v;
      }
    },
  ],
  // Another player beside this one (party, PvP and map-roster branches).
  [
    'crowd',
    s => {
      const other = [...sessions.values()].find(o => o !== s && o.state);
      if (other)
        Object.assign(other.state, {
          mapId: s.state.mapId,
          x: Math.min(s.state.x + 1, 10),
          y: s.state.y,
          hp: other.state.maxHp,
        });
    },
  ],
];
function plan(name) {
  let m;
  if ((m = /^MAP(\d+)_(\d+)_(\d+)$/.exec(name)))
    return {family: 'tile', mapId: +m[1], x: +m[2], y: +m[3], params: []};
  if ((m = /^(JOINMAP|PARTMAP|MAPSAY)(\d+)/.exec(name)))
    return {family: m[1], mapId: +m[2], params: m[1] === 'MAPSAY' ? ['hello'] : []};
  if ((m = /^(USEOBJ|DROPOBJ)(\d+)$/.exec(name))) return {family: m[1], params: []};
  if ((m = /^GETOBJ(\d+)$/.exec(name))) return {family: 'GETOBJ', params: [1]};
  if ((m = /^SPELL(\d+)$/.exec(name))) return {family: 'SPELL', params: []};
  if (name === 'COMMAND') return {family: 'COMMAND', params: ['help', '', '', '']};
  if (name === 'BROADCAST') return {family: 'BROADCAST', params: ['hi']};
  if (/^(MONSTER|ATTACKMONSTER|MVM)/.test(name)) {
    if (!deep) return {family: 'monster', skip: 'needs monster actor context (--deep runs them)'};
    // As the simulation calls them: [player] for MONSTERDIE/ATTACKMONSTER/MONSTERSEE…,
    // [map, attacker, victim] for monster-versus-monster hooks.
    return {family: 'monster', params: /^MVM/.test(name) ? [1, 0, 1] : [2]};
  }
  // Helpers reached through RunScript inherit the caller's Parameter() slots; a
  // helper whose Main takes STRING parameters is reached from a command, so give
  // it empty strings rather than numbers.
  const main = /(?:Sub|Function)\s+Main\s*\(([^)]*)\)/i.exec(sources.get(name) ?? '');
  const types = main ? main[1].split(',').map(p => (/as\s+string/i.test(p) ? '' : 0)) : [];
  return {family: 'helper', params: types.slice(1)};
}
const results = [];
for (const row of corpus.rows) {
  const name = row.name.toUpperCase();
  if (filter && !filter.test(name)) continue;
  const p = plan(name);
  if (p.skip) {
    results.push({name, family: p.family, status: 'skipped', reason: p.skip});
    continue;
  }
  let first = null;
  for (const [variant, setup] of deep ? VARIANTS : [['base', () => {}]]) {
    combatEngine.scriptFlags = structuredClone(flagsBaseline);
    for (const [o, st] of others) o.state = structuredClone(st);
    for (const k of Object.keys(session)) delete session[k];
    Object.assign(session, structuredClone(baseline));
    if (p.mapId && server.internals.maps.has(p.mapId))
      Object.assign(session.state, {mapId: p.mapId, x: p.x ?? 5, y: p.y ?? 5});
    let out;
    setup(session, sources.get(name) ?? '');
    if (!server.internals.bank.validItems(session.inventory.items, 20))
      throw new Error(`coverage variant ${variant} built an invalid bag`);
    try {
      out = combatEngine.runHook(session, name, p.params);
    } catch (error) {
      out = {error: error.message};
    }
    if (out.error) {
      first = {name, family: p.family, status: 'error', error: out.error, variant, value: null};
      break;
    }
    first ??= {name, family: p.family, status: 'ok', error: null, value: out.value ?? null};
  }
  // Typed commands and speech: once per word the script compares with, so each branch runs
  // (a command word with the other player's name and numbers after it).
  if (deep && first?.status === 'ok' && /^(COMMAND\d*|ZONESAY\d+|MAPSAY.*|BROADCAST)$/.test(name)) {
    const words = [
      ...new Set([...(sources.get(name) ?? '').matchAll(/"([^"\r\n]{1,30})"/g)].map(m => m[1])),
    ].slice(0, 150);
    for (const w of words) {
      const params = /^COMMAND/.test(name) ? [w, 'Occupant', '1', '1'] : [`${w} Occupant 1`];
      for (const k of Object.keys(session)) delete session[k];
      Object.assign(session, structuredClone(baseline));
      combatEngine.scriptFlags = structuredClone(flagsBaseline);
      for (const [o, st] of others) o.state = structuredClone(st);
      const other = others[0]?.[0];
      if (other)
        Object.assign(other.state, {
          mapId: session.state.mapId,
          x: Math.min(session.state.x + 1, 10),
          y: session.state.y,
        });
      let out;
      try {
        out = combatEngine.runHook(session, name, params);
      } catch (error) {
        out = {error: error.message};
      }
      if (out.error) {
        first = {
          name,
          family: p.family,
          status: 'error',
          error: out.error,
          variant: `word ${JSON.stringify(w)}`,
          value: null,
        };
        break;
      }
    }
  }
  results.push(first);
}
ctl.abort();
server.closeAllConnections();
server.close();

const by = (list, key) =>
  list.reduce((m, r) => {
    (m[r[key]] ??= []).push(r);
    return m;
  }, {});
const fams = by(results, 'family');
console.log('family'.padEnd(12), 'ok'.padStart(6), 'error'.padStart(6), 'skip'.padStart(6));
for (const [f, list] of Object.entries(fams))
  console.log(
    f.padEnd(12),
    ...['ok', 'error', 'skipped'].map(s => String(list.filter(r => r.status === s).length).padStart(6)),
  );
const causes = {};
for (const r of results.filter(r => r.status === 'error')) {
  const key = r.error
    .replace(/^[A-Z0-9_]+:\d+:\d+: /, '')
    .replace(/\d+/g, '#')
    .slice(0, 90);
  (causes[key] ??= []).push(r.name);
}
console.log('\nTop failure causes:');
for (const [k, v] of Object.entries(causes)
  .sort((a, b) => b[1].length - a[1].length)
  .slice(0, 40))
  console.log(String(v.length).padStart(5), k, '  e.g.', v.slice(0, 3).join(','));
const out = flag('--json');
if (out) writeFileSync(out, JSON.stringify({results, causes}, null, 1));
process.exit(0);
