// Converts the original script corpus to world coordinates (docs/world-merge.md).
// Only provably safe rewrites are automatic; anything else must be converted by hand
// in data/world/script-conversions.json (full sources keyed by original name, pinned
// to the original source's SHA-256). The report lists what is still unconverted.
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {parse, lex} from '../../game/scripting/language.mjs';
import {correctedMonsterCorpus} from '../../game/monsters/script-corrections.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const CHUNK = 12;
// Native -> argument indices of [map, x, y].
const COORD = {
  PLAYERWARP: [1, 2, 3],
  OPENDOOR: [0, 1, 2],
  SPAWNMONSTER: [0, 2, 3],
  SPAWNOBJECT: [0, 3, 4],
  CREATEMAPFLOATTEXT: [0, 1, 2],
  CREATEMAPSTATICTEXT: [0, 1, 2],
  GETTILEATT: [0, 1, 2],
  GETTILEATT2: [0, 1, 2],
  GETTILEISVACANT: [0, 1, 2],
  GETTILENODIRECTIONALWALLS: [0, 1, 2],
  CREATETILEEFFECT: [0, 1, 2],
};
// Native -> [map index, monster/object index].
const MONSTER = {
  DESPAWNMONSTER: [0, 1],
  GETMONSTERTYPE: [0, 1],
  GETMONSTERX: [0, 1],
  GETMONSTERY: [0, 1],
  GETMONSTERHP: [0, 1],
  GETMONSTERDIRECTION: [0, 1],
  GETMONSTERTARGET: [0, 1],
  SETMONSTERTARGET: [0, 1],
  SETMONSTERHP: [0, 1],
  MONSTERATTACKPLAYER: [0, 1],
  MONSTERMAGICATTACKPLAYER: [0, 1],
  CREATEMONSTEREFFECT: [0, 2],
};
const OBJECT = {
  DESTROYOBJECT: [0, 1],
  GETOBJX: [0, 1],
  GETOBJY: [0, 1],
  GETOBJNUM: [0, 1],
  GETOBJVAL: [0, 1],
};
const MAP_ONLY = new Set([
  'GETMAPNAME',
  'GETMAPPLAYERCOUNT',
  'GETMAPISFRIENDLY',
  'GETMAPISPK',
  'GETMAPISARENA',
  'GETMAPOBJVAL',
  'SETMAPOBJVAL',
  'GETBOOTLOCATIONMAP',
  'GETBOOTLOCATIONX',
  'GETBOOTLOCATIONY',
  'MAPMESSAGEALLBUT',
  'MAPMESSAGE',
  'NPCSAY',
  'RESETMAP',
]);
const CONTEXT = {CREATECHARACTEREFFECT: 0, CREATEPLAYEREFFECT: 0};
const WORLD_VALUED = new Set([
  'GETPLAYERX',
  'GETPLAYERY',
  'GETMONSTERX',
  'GETMONSTERY',
  'GETOBJX',
  'GETOBJY',
]);
// GetMapIsFriendly/PK/Arena always return 0 in the original (ExamineBit's Byte 255 is
// never "True"), whatever the map, so they need no conversion.
const ZONE_QUERY = {GETMAPNAME: 'GetZoneName'};
const ALWAYS_ZERO = new Set(['GETMAPISFRIENDLY', 'GETMAPISPK', 'GETMAPISARENA']);
// Natives added by the world merge (game/combat/combat.mjs, game/monsters/services.mjs).
const L = name => ({name, type: 'LONG'}),
  S = name => ({name, type: 'STRING'});
export const WORLD_NATIVES = [
  ['PlayerInArea', 'FUNCTION', [L('Player'), L('Map'), L('X1'), L('Y1'), L('X2'), L('Y2')], 'LONG'],
  ['GetAreaPlayerCount', 'FUNCTION', [L('Map'), L('X1'), L('Y1'), L('X2'), L('Y2')], 'LONG'],
  [
    'MapAreaMessage',
    'SUB',
    [L('Map'), L('X1'), L('Y1'), L('X2'), L('Y2'), S('Message'), L('MsgColor')],
    'VOID',
  ],
  [
    'MapAreaMessageAllBut',
    'SUB',
    [L('Map'), L('X1'), L('Y1'), L('X2'), L('Y2'), L('Player'), S('Message'), L('MsgColor')],
    'VOID',
  ],
  ['ResetMapArea', 'SUB', [L('Map'), L('X1'), L('Y1'), L('X2'), L('Y2')], 'VOID'],
  ['NearbyMessage', 'SUB', [L('Player'), S('Message'), L('MsgColor')], 'VOID'],
  ['NearbyMessageAllBut', 'SUB', [L('Player'), L('Except'), S('Message'), L('MsgColor')], 'VOID'],
  ['GetZoneName', 'FUNCTION', [L('Map'), L('X'), L('Y')], 'STRING'],
  ['GetZoneIsFriendly', 'FUNCTION', [L('Map'), L('X'), L('Y')], 'LONG'],
  ['GetZoneIsPK', 'FUNCTION', [L('Map'), L('X'), L('Y')], 'LONG'],
  ['GetZoneIsArena', 'FUNCTION', [L('Map'), L('X'), L('Y')], 'LONG'],
  ['CompleteQuest', 'SUB', [L('Player'), L('Quest')], 'VOID'],
  ['QuestCompleted', 'FUNCTION', [L('Player'), L('Quest')], 'LONG'],
  ['GetMapWidth', 'FUNCTION', [L('Map')], 'LONG'],
  ['GetMonsterBase', 'FUNCTION', [L('Map'), L('X'), L('Y')], 'LONG'],
  ['GetPlayerArea', 'FUNCTION', [L('Player')], 'LONG'],
  ['GetObjectBase', 'FUNCTION', [L('Map'), L('X'), L('Y')], 'LONG'],
  ['GetMapHeight', 'FUNCTION', [L('Map')], 'LONG'],
];

// Hook names that carry an original map (and tile) -> their world names.
export function hookHome(name) {
  let m = /^MAP(\d+)_(\d+)_(\d+)$/i.exec(name);
  if (m) return {kind: 'tile', map: +m[1], x: +m[2], y: +m[3]};
  m = /^MAPCLICK(\d+)_(\d+)_(\d+)$/i.exec(name);
  if (m) return {kind: 'click', map: +m[1], x: +m[2], y: +m[3]};
  m = /^(JOINMAP|PARTMAP|MAPSAY)(\d+)$/i.exec(name);
  if (m) return {kind: m[1].toUpperCase(), map: +m[2]};
  return null;
}
export function worldHookName(name, legacy) {
  const home = hookHome(name);
  if (!home) return name;
  const at = legacy[home.map];
  // A map number with no data is a blank map: its own world map, whose one zone has
  // its number. JOINMAP/PARTMAP<n> still fire for it; chat runs ZONESAY<zone> only.
  if (!at) return home.kind === 'MAPSAY' ? `ZONESAY${home.map}` : name;
  if (home.kind === 'tile') return `MAP${at.map}_${at.x + home.x}_${at.y + home.y}`;
  if (home.kind === 'click') return `MAPCLICK${at.map}_${at.x + home.x}_${at.y + home.y}`;
  return {JOINMAP: 'JOINZONE', PARTMAP: 'PARTZONE', MAPSAY: 'ZONESAY'}[home.kind] + home.map;
}

export function convertScripts({root, legacy, worldMaps}) {
  const src = f => JSON.parse(readFileSync(path.join(root, 'data/source/game', f), 'utf8'));
  const manifest = JSON.parse(
    readFileSync(path.join(root, 'data/world/monster-script-corrections.json'), 'utf8'),
  );
  const corpus = correctedMonsterCorpus(src('scripts.json'), manifest);
  const conversionsFile = path.join(root, 'data/world/script-conversions.json');
  const conversions = existsSync(conversionsFile)
    ? JSON.parse(readFileSync(conversionsFile, 'utf8')).scripts
    : {};
  const sizeOf = new Map(worldMaps.map(m => [m.id, m.chunks.length]));
  const single = m => legacy[m] && sizeOf.get(legacy[m].map) === 1;
  const spawnBase = old => {
    const at = legacy[old],
      map = worldMaps.find(w => w.id === at.map);
    return map.spawns.findIndex(s => s.id === old) * 21;
  };
  const rows = [],
    report = {converted: [], manual: [], handConverted: [], unchanged: 0, stale: []};
  const monsterHomes = findMonsterHomes(corpus.rows, root);
  const used = new Set();
  for (const row of corpus.rows) {
    const name = worldHookName(row.name, legacy),
      key = row.name.toUpperCase(),
      hand = conversions[key];
    if (used.has(name.toUpperCase())) throw new Error(`Script name collision after conversion: ${name}`);
    used.add(name.toUpperCase());
    const result = convertSource(row, {legacy, single, spawnBase, monsterHomes});
    let source = result.source,
      status = result.issues.length ? 'manual' : result.edits ? 'converted' : 'unchanged';
    if (hand) {
      if (hand.originalSha256 !== row.sourceSha256) report.stale.push(row.name);
      else {
        source = hand.source;
        status = 'hand';
      }
    }
    if (status === 'manual') report.manual.push({name: row.name, issues: result.issues});
    else if (status === 'hand') report.handConverted.push(row.name);
    else if (status === 'converted') report.converted.push(row.name);
    else report.unchanged++;
    parse(source, name);
    if (result.dead && status === 'manual') status = 'converted';
    rows.push({
      ...row,
      name,
      source,
      sourceSha256: sha(source),
      ...(source !== row.source
        ? {originalName: row.name, worldConversion: status}
        : name !== row.name
          ? {originalName: row.name}
          : {}),
    });
  }
  // Only hooks whose name carries an original map are renamed; other names keep their spelling.
  const renamed = new Map(
    corpus.rows
      .filter((r, i) => rows[i].name !== r.name)
      .map(r => [r.name.toUpperCase(), worldHookName(r.name, legacy)]),
  );
  const rename = n => renamed.get(n.toUpperCase()) ?? n;
  const hooks = src('hook-policy.json'),
    spells = src('spell-policy.json');
  const renameKeys = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [rename(k), v]));
  hooks.present = hooks.present.map(rename);
  for (const group of ['encounters', 'lifecycle'])
    if (hooks[group]?.pins) hooks[group].pins = renameKeys(hooks[group].pins);
  hooks.genericSources = renameKeys(hooks.genericSources);
  const start = hooks.lifecycle?.start,
    at = start && legacy[start.mapId];
  if (at) hooks.lifecycle.start = {mapId: at.map, x: at.x + start.x, y: at.y + start.y};
  spells.present = spells.present.map(rename);
  spells.pins = renameKeys(spells.pins);
  const pretty = v => JSON.stringify(v, null, 2) + '\n';
  const base = Math.max(...corpus.natives.map(n => n.index));
  const natives = [
    ...corpus.natives,
    ...WORLD_NATIVES.filter(
      ([name]) => !corpus.natives.some(n => n.name.toUpperCase() === name.toUpperCase()),
    ).map(([name, kind, params, result], i) => ({
      name,
      kind,
      params,
      result,
      index: base + 1 + i,
      world: true,
    })),
  ];
  const files = new Map([
    [
      'scripts.json',
      pretty({
        ...corpus,
        natives,
        provenance: {
          ...corpus.provenance,
          world: 'Converted to world coordinates by tools/stitch_world.mjs (docs/world-merge.md).',
        },
        rows,
      }),
    ],
    ['hook-policy.json', pretty(hooks)],
    ['spell-policy.json', pretty(spells)],
  ]);
  const summary = `scripts: ${report.unchanged} unchanged, ${report.converted.length} converted, ${report.handConverted.length} converted by hand, ${report.manual.length} still need hand conversion${report.stale.length ? `, ${report.stale.length} stale hand conversions` : ''}`;
  return {files, report: {...report, summary}};
}

// Monster -> the original maps it lives on: its natural spawn lists, plus scripts that
// spawn it on a fixed map. Monster hooks (ATTACKMONSTER<n>, MONSTERDIE<n>, ...) run there.
export function findMonsterHomes(rows, root) {
  const homes = new Map(),
    add = (monster, map) => (homes.get(monster) ?? homes.set(monster, new Set()).get(monster)).add(map);
  const dir = path.join(root, 'data/source/game/maps');
  for (const r of JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8'))) {
    const m = JSON.parse(readFileSync(path.join(dir, `map_${String(r.id).padStart(4, '0')}.json`), 'utf8'));
    for (const s of m.monsterSpawns ?? []) if (s.monster > 0) add(s.monster, m.id);
  }
  for (const r of rows)
    for (const call of r.source.matchAll(/SpawnMonster\s*\(\s*(\d+)\s*,\s*(\d+)\s*,/gi))
      add(Number(call[2]), Number(call[1]));
  return homes;
}
const MONSTER_HOOK = /^(ATTACKMONSTER|MONSTERDIE|MONSTERKILL|MONSTERSEE|MVMATTACK|MVMDIE|MVMSEE)(\d+)$/i;

// One script: returns {source, edits, issues}.
export function convertSource(row, {legacy, single, spawnBase, monsterHomes = new Map()}) {
  const source = row.source,
    ast = parse(source, row.name),
    tokens = lex(source, row.name),
    issues = [],
    edits = [];
  let home = hookHome(row.name);
  // Monster hooks run where the monster lives: one known map, or only single rooms.
  const hookMonster = MONSTER_HOOK.exec(row.name),
    lives = hookMonster ? [...(monsterHomes.get(Number(hookMonster[2])) ?? [])].filter(m => legacy[m]) : [];
  if (!home && lives.length === 1) home = {kind: 'monster', map: lives[0]};
  const homeAt = home && legacy[home.map];
  // The player is on the hook's own map while it runs, except in PARTMAP.
  const homeKnown = !!homeAt && home.kind !== 'PARTMAP';
  const homeSingle = (homeKnown && single(home.map)) || (lives.length > 1 && lives.every(single));
  // A hook for a map that no longer exists can never run: its fixed positions are still
  // converted (it can be called by name), and nothing that depends on its map is flagged.
  const deadHook = !!home && !homeAt && home.kind !== 'monster';
  const tokenAt = new Map(tokens.map((t, i) => [t.offset, i]));
  const text = n => source.slice(start(n), end(n));
  function start(n) {
    return n.kind === 'binary' ? start(n.left) : n.loc.offset;
  }
  function end(n) {
    if (n.kind === 'number' || n.kind === 'variable')
      return n.loc.offset + (n.kind === 'number' ? n.value.length : n.name.length);
    if (n.kind === 'string') {
      let i = tokenAt.get(n.loc.offset);
      return tokens[i + 1].offset;
    }
    if (n.kind === 'unary') return end(n.value);
    if (n.kind === 'binary') return end(n.right);
    if (n.kind === 'call') {
      let i = tokenAt.get(n.loc.offset) + 1,
        depth = 0;
      for (; i < tokens.length; i++) {
        if (tokens[i].value === '(') depth++;
        else if (tokens[i].value === ')' && --depth === 0) return tokens[i].offset + 1;
      }
    }
    throw new Error(`Cannot measure ${n.kind}`);
  }
  // Assignments and loop variables, for a light data-flow view of variables.
  const assigned = new Map(),
    loopVars = new Map(),
    params = new Set(),
    spelling = new Map();
  const visit = (n, fn) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      for (const v of n) visit(v, fn);
      return;
    }
    fn(n);
    for (const [k, v] of Object.entries(n)) if (k !== 'loc' && v && typeof v === 'object') visit(v, fn);
  };
  for (const p of ast.procedures) for (const q of p.params) params.add(q.name.toUpperCase());
  visit(ast, n => {
    if (n.kind === 'assign') {
      (
        assigned.get(n.name.toUpperCase()) ?? assigned.set(n.name.toUpperCase(), []).get(n.name.toUpperCase())
      ).push(n.value);
      spelling.set(n.name.toUpperCase(), n.name);
    }
    if (n.kind === 'for') loopVars.set(n.name.toUpperCase(), n);
  });
  const callName = n => (n?.kind === 'call' ? n.name.toUpperCase() : null);
  // literal | map (a player's map) | world (a world-valued coordinate) | unknown
  function kind(n, seen = new Set()) {
    if (!n) return 'unknown';
    if (n.kind === 'number') return 'literal';
    if (n.kind === 'unary' && n.op === '-' && n.value.kind === 'number') return 'negative';
    if (callName(n) === 'GETPLAYERMAP') return 'map';
    if (WORLD_VALUED.has(callName(n))) return 'world';
    if (n.kind === 'binary' && ['+', '-'].includes(n.op)) {
      const a = kind(n.left, seen),
        b = kind(n.right, seen);
      if (
        (a === 'world' && ['literal', 'world-free'].includes(b)) ||
        (b === 'world' && a === 'literal' && n.op === '+')
      )
        return 'world';
      if (a === 'literal' && b === 'literal') return 'literal-expr';
      return a === 'world' || b === 'world' ? 'world-mixed' : 'unknown';
    }
    if (n.kind === 'variable') {
      const v = n.name.toUpperCase();
      if (seen.has(v)) return 'unknown';
      seen.add(v);
      if (loopVars.has(v)) return 'loop';
      const values = assigned.get(v);
      if (!values) return params.has(v) ? 'param' : 'unknown';
      // V = V +/- n keeps V's kind (a step from a world position is still one).
      const self = x =>
        x.kind === 'binary' &&
        ['+', '-'].includes(x.op) &&
        x.left.kind === 'variable' &&
        x.left.name.toUpperCase() === v &&
        ['number', 'variable'].includes(x.right.kind) &&
        x.right.name?.toUpperCase() !== v;
      const kinds = new Set(values.filter(x => !self(x)).map(x => kind(x, new Set(seen))));
      if (!kinds.size) return 'unknown';
      if (kinds.size === 1)
        return {literal: 'variable-literal', map: 'map', world: 'world'}[[...kinds][0]] ?? 'unknown';
      return 'unknown';
    }
    return 'unknown';
  }
  const playerOf = n => (callName(n) === 'GETPLAYERMAP' && n.args.length === 1 ? text(n.args[0]) : null);
  // Which axis a world-valued expression measures: 'x', 'y' or null.
  function axisOf(n, seen = new Set()) {
    const c = callName(n);
    if (['GETPLAYERX', 'GETMONSTERX', 'GETOBJX'].includes(c)) return 'x';
    if (['GETPLAYERY', 'GETMONSTERY', 'GETOBJY'].includes(c)) return 'y';
    if (n?.kind === 'binary' && ['+', '-'].includes(n.op))
      return axisOf(n.left, seen) ?? axisOf(n.right, seen);
    if (n?.kind === 'variable') {
      const v = n.name.toUpperCase();
      if (seen.has(v)) return null;
      seen.add(v);
      const axes = new Set((assigned.get(v) ?? []).map(x => axisOf(x, new Set(seen))).filter(Boolean));
      return axes.size === 1 ? [...axes][0] : null;
    }
    return null;
  }
  // The map a script's own player is on, as script text (for map-size bounds).
  const ownMap = () => {
    for (const [v, values] of assigned)
      if (values.length === 1 && callName(values[0]) === 'GETPLAYERMAP') return spelling.get(v);
    for (const p of ast.procedures)
      for (const q of p.params) if (/^player$/i.test(q.name)) return `GetPlayerMap(${q.name})`;
    return null;
  };
  // A variable assigned exactly one number (Map = 90): its value.
  const constant = n => {
    if (n?.kind !== 'variable') return null;
    const v = assigned.get(n.name.toUpperCase());
    return v?.length === 1 && v[0].kind === 'number' ? Number(v[0].value) : null;
  };
  const singleConstant = n => {
    const v = constant(n);
    return v !== null && (!legacy[v] || single(v));
  };
  // The player whose map an expression is: GetPlayerMap(P) or a variable set once from it.
  const mapPlayer = n =>
    playerOf(n) ?? (n?.kind === 'variable' ? storedPlayer(n, {loc: {offset: Infinity}}) : null);
  // V = GetPlayerMap(P) assigned once, P a plain name, and no warp between it and the use.
  const warps = [];
  visit(ast, n => {
    if (callName(n) === 'PLAYERWARP') warps.push(n);
  });
  function storedPlayer(variable, use) {
    if (variable.kind !== 'variable') return null;
    const values = assigned.get(variable.name.toUpperCase());
    if (values?.length !== 1 || callName(values[0]) !== 'GETPLAYERMAP') return null;
    const p = values[0].args[0];
    if (p?.kind !== 'variable' || (assigned.get(p.name.toUpperCase())?.length ?? 0) > 1) return null;
    const from = values[0].loc.offset,
      to = use.loc.offset;
    // A warp in between moves the player, unless it keeps them on the same map.
    const sameMap = w => {
      const m = w.args[1];
      return (
        m &&
        ((m.kind === 'variable' && m.name.toUpperCase() === variable.name.toUpperCase()) ||
          playerOf(m) !== null)
      );
    };
    return warps.some(w => w.loc.offset > from && w.loc.offset < to && !sameMap(w)) || to < from
      ? null
      : p.name;
  }
  const replace = (n, value) => edits.push([start(n), end(n), String(value)]);
  const issue = (n, why) => issues.push(`line ${n.loc.line}: ${why}`);
  const rect = at => [at.x, at.y, at.x + CHUNK - 1, at.y + CHUNK - 1].join(', ');
  // The original map a condition or call refers to, for X/Y literals near it.
  function offsetFor(context) {
    const at = context && legacy[context];
    return at ? {x: at.x, y: at.y, single: single(context)} : null;
  }

  function convertCall(n, condition) {
    const name = callName(n);
    if (COORD[name]) {
      const [mi, xi, yi] = COORD[name],
        map = n.args[mi],
        x = n.args[xi],
        y = n.args[yi];
      if (!map || !x || !y) return;
      if (singleConstant(map)) return;
      const mk = kind(map),
        xk = kind(x),
        yk = kind(y);
      if (mk === 'literal') {
        const m = Number(map.value),
          at = legacy[m];
        if (!at || single(m)) return;
        if (xk === 'literal' && yk === 'literal') {
          replace(map, at.map);
          replace(x, at.x + Number(x.value));
          replace(y, at.y + Number(y.value));
          return;
        }
        return issue(n, `${n.name} on merged map ${m} with a computed position`);
      }
      if (xk === 'world' && yk === 'world') return;
      if (mk === 'map' || homeKnown) {
        const ctx =
          offsetFor(condition) ?? (homeKnown ? {x: homeAt.x, y: homeAt.y, single: homeSingle} : null);
        if (ctx?.single || (ctx && ctx.x === 0 && ctx.y === 0 && homeSingle)) return;
        if (ctx && ['literal', 'world'].includes(xk) && ['literal', 'world'].includes(yk)) {
          if (xk === 'literal') replace(x, ctx.x + Number(x.value));
          if (yk === 'literal') replace(y, ctx.y + Number(y.value));
          return;
        }
      }
      if (homeSingle) return;
      return issue(n, `${n.name} at a position that depends on the old map (${xk}, ${yk})`);
    }
    if (MONSTER[name] || OBJECT[name]) {
      const [mi, ii] = MONSTER[name] ?? OBJECT[name],
        map = n.args[mi],
        index = n.args[ii];
      if (!map || !index) return;
      if (singleConstant(map)) return;
      const mk = kind(map),
        ik = kind(index);
      if (mk === 'literal') {
        const m = Number(map.value),
          at = legacy[m];
        if (!at || single(m)) return;
        replace(map, at.map);
        if (ik === 'literal') {
          if (OBJECT[name]) return issue(n, `${n.name} with a fixed object slot on merged map ${m}`);
          replace(index, spawnBase(m) + Number(index.value));
        } else if (ik !== 'unknown' && ik !== 'param' && !(ik === 'variable-literal'))
          return issue(n, `${n.name} with a computed slot on merged map ${m}`);
        else if (ik === 'variable-literal')
          return issue(n, `${n.name} with a fixed slot (via a variable) on merged map ${m}`);
        return;
      }
      if (['literal', 'variable-literal', 'loop'].includes(ik) && !homeSingle) {
        const player = mapPlayer(map);
        if (!player) return issue(n, `${n.name} with a fixed slot on the player's map`);
        // Slot k of the area the player stands in (docs/world-merge.md: index = area ordinal * slots + k).
        const base = `${MONSTER[name] ? 'GetMonsterBase' : 'GetObjectBase'}(${text(map)}, GetPlayerX(${player}), GetPlayerY(${player}))`;
        return replace(
          index,
          index.kind === 'number' ? `${base} + ${index.value}` : `(${base} + ${text(index)})`,
        );
      }
      return;
    }
    if (CONTEXT[name] !== undefined) {
      const map = n.args[CONTEXT[name]];
      if (kind(map) !== 'literal') return;
      const m = Number(map.value),
        at = legacy[m];
      if (at && !single(m)) replace(map, at.map);
      return;
    }
    if (MAP_ONLY.has(name)) {
      const map = n.args[0];
      if (!map) return;
      const mk = kind(map),
        args = n.args.slice(1).map(text);
      if (ALWAYS_ZERO.has(name)) return;
      if (mk === 'literal') {
        const m = Number(map.value),
          at = legacy[m];
        if (!at || single(m)) return;
        if (ZONE_QUERY[name]) return replace(n, `${ZONE_QUERY[name]}(${at.map}, ${at.x}, ${at.y})`);
        if (name === 'GETMAPPLAYERCOUNT') return replace(n, `GetAreaPlayerCount(${at.map}, ${rect(at)})`);
        if (name === 'MAPMESSAGE')
          return replace(n, `MapAreaMessage(${at.map}, ${rect(at)}, ${args.join(', ')})`);
        if (name === 'MAPMESSAGEALLBUT')
          return replace(n, `MapAreaMessageAllBut(${at.map}, ${rect(at)}, ${args.join(', ')})`);
        if (name === 'RESETMAP') return replace(n, `ResetMapArea(${at.map}, ${rect(at)})`);
        return issue(n, `${n.name} on merged map ${m}`);
      }
      if (homeSingle) return;
      const player = playerOf(map);
      if (player && ZONE_QUERY[name])
        return replace(
          n,
          `${ZONE_QUERY[name]}(GetPlayerMap(${player}), GetPlayerX(${player}), GetPlayerY(${player}))`,
        );
      if (player && name === 'MAPMESSAGE') return replace(n, `NearbyMessage(${player}, ${args.join(', ')})`);
      if (player && name === 'MAPMESSAGEALLBUT')
        return replace(n, `NearbyMessageAllBut(${player}, ${args.join(', ')})`);
      if (homeKnown && !homeSingle && mk === 'map') {
        if (name === 'GETMAPPLAYERCOUNT')
          return replace(n, `GetAreaPlayerCount(${homeAt.map}, ${rect(homeAt)})`);
        if (name === 'RESETMAP') return replace(n, `ResetMapArea(${homeAt.map}, ${rect(homeAt)})`);
      }
      return issue(n, `${n.name} on the player's map`);
    }
  }

  // Comparisons with original map numbers and tile positions.
  const COMPARE = new Set(['=', '<>', '<', '>', '<=', '>=']);
  function mapsIn(n, out = new Set()) {
    visit(n, x => {
      if (x.kind === 'binary' && COMPARE.has(x.op)) {
        const [a, b] = [x.left, x.right];
        for (const [p, q] of [
          [a, b],
          [b, a],
        ])
          if ((callName(p) === 'GETPLAYERMAP' || kind(p) === 'map') && q.kind === 'number')
            out.add(Number(q.value));
      }
    });
    return out;
  }
  // inherited: the original map an enclosing condition established (If GetPlayerMap(P) = m).
  function convertCondition(cond, inherited = null) {
    const allMaps = [...mapsIn(cond)],
      maps = allMaps.filter(m => legacy[m]),
      context = maps.length === 1 ? maps[0] : maps.length ? null : inherited;
    if (allMaps.length && !maps.length) return null; // only maps that no longer exist
    visit(cond, n => {
      if (n.kind !== 'binary' || !COMPARE.has(n.op)) return;
      for (const [p, q] of [
        [n.left, n.right],
        [n.right, n.left],
      ]) {
        if (q.kind !== 'number') continue;
        const pk = callName(p) === 'GETPLAYERMAP' ? 'map' : kind(p),
          value = Number(q.value);
        if (pk === 'map') {
          const at = legacy[value];
          if (!at || single(value)) continue;
          const player = playerOf(p) ?? storedPlayer(p, n);
          if (!player) return issue(n, `compares a stored map with merged map ${value}`);
          if (n.op === '=') return replace(n, `PlayerInArea(${player}, ${at.map}, ${rect(at)})`);
          if (n.op === '<>') return replace(n, `(Not PlayerInArea(${player}, ${at.map}, ${rect(at)}))`);
          return issue(n, `orders map numbers (${n.op}) against merged map ${value}`);
        }
        let axis = ['GETPLAYERX', 'GETMONSTERX', 'GETOBJX'].includes(callName(p))
          ? 'x'
          : ['GETPLAYERY', 'GETMONSTERY', 'GETOBJY'].includes(callName(p))
            ? 'y'
            : null;
        if (!axis && kind(p) === 'world') {
          // Lower bounds hold in world coordinates too; anything else is a position or an
          // old-map edge (10/11) that needs the map's real size.
          if (
            (n.op === '<' && value <= 1) ||
            (n.op === '>=' && value <= 1) ||
            (n.op === '>' && value === 0 && false)
          )
            continue;
          const a = axisOf(p),
            m = ownMap();
          // A position on an original map the condition (or an enclosing one) names:
          // shift by that map's block offset.
          const named = offsetFor(context);
          if (a && named) {
            if (!named.single && named[a]) replace(q, named[a] + value);
            continue;
          }
          if (homeSingle) continue;
          if (a && m && [10, 11, 12].includes(value) && ['>', '>=', '<', '<='].includes(n.op)) {
            const k = 12 - value,
              size = `GetMap${a === 'x' ? 'Width' : 'Height'}(${m})`;
            replace(q, k ? `(${size} - ${k})` : size);
            continue;
          }
          if (a && homeKnown) {
            if (homeAt[a]) replace(q, homeAt[a] + value);
            continue;
          }
          issue(n, `compares ${p.kind === 'variable' ? p.name : p.name} (a world position) with ${value}`);
          continue;
        }
        if (axis) {
          // Same lower-bound rule for direct calls; upper bounds need the map size.
          if ((n.op === '<' && value <= 1) || (n.op === '>=' && value <= 1)) continue;
          const ctx =
            offsetFor(context) ?? (homeKnown ? {x: homeAt.x, y: homeAt.y, single: homeSingle} : null);
          if (ctx?.single) continue;
          if (!ctx) {
            if (maps.length > 1) issue(n, 'compares a position under several maps');
            else issue(n, `compares ${p.name} with a fixed position on an unknown map`);
            return;
          }
          if (ctx[axis]) replace(q, ctx[axis] + value);
          continue;
        }
        if (
          p.kind === 'variable' &&
          (/MAP/i.test(p.name) || kind(p) === 'map') &&
          legacy[value] &&
          !single(value)
        )
          issue(n, `compares ${p.name} with merged map ${value}`);
      }
    });
    return context;
  }
  // Walk statements; a condition's map context applies to the calls it guards.
  function walkStatements(list, context) {
    for (const s of list ?? []) {
      if (s.kind === 'if') {
        const c = convertCondition(s.condition, context);
        walkExpr(s.condition, c ?? context, true);
        walkStatements(s.yes, c ?? context);
        walkStatements(s.no, context);
        continue;
      }
      if (s.kind === 'while') {
        const c = convertCondition(s.condition, context);
        walkExpr(s.condition, c ?? context, true);
        walkStatements(s.body, context);
        continue;
      }
      if (s.kind === 'select') {
        const sel = s.value;
        const merged = s.cases
          .flatMap(c => c.values ?? [])
          .some(v => v.kind === 'number' && legacy[v.value] && !single(Number(v.value)));
        // Each Case is an original map: select on the area the player stands in instead
        // (an area's id is its original map number; a single room's is its map number).
        if (merged && callName(sel) === 'GETPLAYERMAP' && sel.args.length === 1)
          replace(sel, `GetPlayerArea(${text(sel.args[0])})`);
        else if (merged && kind(sel) === 'map')
          for (const c of s.cases)
            for (const v of c.values ?? [])
              if (v.kind === 'number' && legacy[v.value] && !single(Number(v.value)))
                issue(v, `Select Case on the player's map with merged map ${v.value}`);
        walkExpr(sel, context);
        walkStatements(s.preamble, context);
        for (const c of s.cases) {
          for (const v of c.values ?? []) walkExpr(v, context);
          walkStatements(c.body, context);
        }
        continue;
      }
      if (s.kind === 'for') {
        walkExpr(s.from, context);
        walkExpr(s.to, context);
        walkStatements(s.body, context);
        continue;
      }
      if (s.kind === 'assign') {
        convertCondition(s.value);
        walkExpr(s.value, context);
        continue;
      }
      if (s.kind === 'callStatement') {
        walkExpr(s.value, context);
        continue;
      }
    }
  }
  function walkExpr(n, context, _isCondition = false) {
    visit(n, x => {
      if (x.kind === 'call') convertCall(x, context);
    });
  }
  for (const p of ast.procedures) walkStatements(p.body, null);
  for (const c of ast.constants) walkExpr(c.value, null);
  // Apply edits: outermost replacement wins; nested edits inside a replaced span are dropped.
  edits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const kept = [];
  for (const e of edits) {
    const last = kept.at(-1);
    if (last && e[0] < last[1]) {
      if (e[1] > last[1]) throw new Error(`${row.name}: overlapping rewrites`);
      continue;
    }
    kept.push(e);
  }
  let out = source;
  for (const [a, b, t] of kept.reverse()) out = out.slice(0, a) + t + out.slice(b);
  return {source: out, edits: kept.length, issues: deadHook ? [] : issues, dead: deadHook};
}
