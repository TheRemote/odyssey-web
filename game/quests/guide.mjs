// Written quest guides, made from the quest's route (game/quests/quests.mjs QuestRoutes.detail):
// the way is cut into steps where something happens (a warp, a map edge, a script tile, a key,
// a door, a monster to defeat) or where a long walk turns, and each step gets a sentence and the
// tiles it covers, which the /quests pages draw as a picture of the map.
//
// names: {map(id), object(id), monster(id), npc(id), zone(mapId,x,y), monstersAt(mapId,points)}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
export function compass(dx, dy) {
  if (!dx && !dy) return '';
  return COMPASS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
}
const list = items =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
// "the Blood Key", but "The Old Raft" as it is (names that start with an article keep it).
const the = name => (/^(the|a|an)\s/i.test(name) ? name : `the ${name}`);
const an = name => (/^(the|a|an)\s/i.test(name) ? name : `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`);
function requirementText(requires, names) {
  if (!requires) return '';
  const parts = [];
  if (requires.level) parts.push(`level ${requires.level} or higher`);
  for (const o of requires.objects ?? []) parts.push(an(names.object(o)));
  return parts.length ? ` (it needs ${list(parts)})` : '';
}
// Where the way goes: a map's name, or the spot when it stays on the same map.
const goes = note => (note.to?.[0] === note.at?.[0] ? `(${note.to[1]}, ${note.to[2]})` : null);
function sourceText(note, names) {
  const s = (note.sources ?? [])[0];
  if (!s) return '';
  if (s.kind === 'loot') return ` ${names.monster(s.monster)}s on ${names.map(s.mapId)} drop it.`;
  if (s.kind === 'npc') return ` ${names.npc(s.npc)} on ${names.map(s.mapId)} trades it.`;
  return ` It can be found on ${names.map(s.mapId)}.`;
}
// One sentence for a note: what to do at that point of the way.
export function noteText(note, names) {
  const dest = note.to ? (goes(note) ?? names.map(note.to[0])) : '';
  const spot = a => `(${a[1]}, ${a[2]})`;
  switch (note.kind) {
    case 'retrigger':
      return `You arrive on a warp tile at ${spot(note.at)}: step off it and back on.`;
    case 'warp':
      return `Step onto the warp at ${spot(note.at)} to go to ${dest}.`;
    case 'edge':
      return `Walk off the ${note.dir} edge into ${dest}.`;
    case 'script':
      return `Step onto the tile at ${spot(note.at)}, which takes you to ${dest}${requirementText(note.requires, names)}.`;
    case 'click':
      return `Click the tile at ${spot(note.at)} to go to ${dest}${requirementText(note.requires, names)}.`;
    case 'kill':
      return `Defeat the ${names.monster(note.monster)} here: defeating it takes you to ${dest}.`;
    case 'key':
      if (note.opens) {
        const target = note.targets
          ? list(note.targets.filter(Boolean).map(spot))
          : note.target
            ? spot(note.target)
            : 'ahead';
        if (note.from === 'plate')
          return `Step on the touch plate at ${spot(note.at)} to open the way at ${target}.`;
        if (note.from === 'click')
          return `Click the tile at (${note.click[0]}, ${note.click[1]}) to open the way at ${target}.`;
        return `Step onto ${spot(note.at)} to open the way at ${target}.`;
      }
      return note.from === 'script'
        ? `Step onto ${spot(note.at)} to receive ${the(note.keyName)}.`
        : `Pick up ${the(note.keyName)} at ${spot(note.at)}.`;
    case 'loot':
      return `Defeat ${names.monster(note.monster)}s here until one drops ${the(note.keyName)}.`;
    case 'npc':
      return note.costName
        ? `Trade ${the(note.costName)} with ${names.npc(note.npc)} for ${the(note.keyName)}.`
        : `Trade with ${names.npc(note.npc)} for ${the(note.keyName)}.`;
    case 'door':
      return `Use ${the(note.keyName)} on the door at ${spot(note.at)}.`;
    case 'locked':
      if (note.requirement)
        return `You need ${an(note.keyName)} here; bring one with you.${sourceText(note, names)}`;
      return note.opens
        ? `The way at ${spot(note.at)} is opened from elsewhere; open it first.`
        : `The door at ${spot(note.at)} needs ${the(note.keyName)}; bring one with you.${sourceText(note, names)}`;
    default:
      return '';
  }
}
const MAX_STEP_TILES = 36; // a long walk is split so each picture stays readable

// What the way collects (keys, items a script asks for), for the guide's "You will need" list.
export function needs(detail, names) {
  const out = [],
    seen = new Set();
  for (const n of detail.notes) {
    if (!['key', 'loot', 'npc'].includes(n.kind) || n.opens || seen.has(n.key)) continue;
    seen.add(n.key);
    const how =
      n.kind === 'loot'
        ? `dropped by ${names.monster(n.monster)}s on ${names.map(n.at[0])}`
        : n.kind === 'npc'
          ? `from ${names.npc(n.npc)} on ${names.map(n.at[0])}${n.costName ? ` for ${an(n.costName)}` : ''}`
          : n.from === 'script'
            ? `given at (${n.at[1]}, ${n.at[2]}) on ${names.map(n.at[0])}`
            : `found at (${n.at[1]}, ${n.at[2]}) on ${names.map(n.at[0])}`;
    out.push({name: n.keyName ?? names.object(n.key), how});
  }
  for (const n of detail.notes)
    if (n.kind === 'locked' && !n.opens && !seen.has(n.key)) {
      seen.add(n.key);
      out.push({name: n.keyName ?? names.object(n.key), how: 'not found on the way: bring one'});
    }
  return out;
}
// steps: [{text, mapId, mapName, points:[[x,y]...], marks:[{x,y,kind}], monsters:[names]}]
export function buildGuide(detail, start, names, {startName = 'the centre of Crendale'} = {}) {
  const path = [[start.mapId, start.x, start.y], ...detail.path];
  const byStep = new Map();
  for (const n of detail.notes)
    (byStep.get(n.step + 1) ?? byStep.set(n.step + 1, []).get(n.step + 1)).push(n);
  const steps = [];
  let cur = null;
  const flush = (notes = []) => {
    if (!cur) return;
    const first = cur.points[0],
      last = cur.points.at(-1),
      dir = compass(last[0] - first[0], last[1] - first[1]);
    const zone = names.zone(cur.mapId, last[0], last[1]);
    const walk =
      cur.points.length > 1
        ? `${steps.length ? 'Walk' : `From ${startName}, walk`} ${dir ? `${dir} ` : ''}to (${last[0]}, ${last[1]})${zone && zone !== cur.mapName ? ` in ${zone}` : ''}.`
        : '';
    // One lever opening several tiles: one sentence naming them all.
    const said = [],
      levers = new Map();
    for (const n of notes) {
      if (n.kind === 'key' && n.opens) {
        const k = `${n.from}:${n.at.join(',')}:${n.click ?? ''}`;
        if (levers.has(k)) {
          levers.get(k).targets.push(n.target);
          continue;
        }
        const merged = {...n, targets: [n.target]};
        levers.set(k, merged);
        said.push(merged);
      } else said.push(n);
    }
    const text = [walk, ...said.map(n => noteText(n, names))].filter(Boolean).join(' ');
    const marks = notes
      .filter(n => n.at && n.at[0] === cur.mapId)
      .map(n => ({x: n.at[1], y: n.at[2], kind: n.kind}));
    steps.push({
      text,
      mapId: cur.mapId,
      mapName: cur.mapName,
      points: cur.points,
      marks,
      monsters: names.monstersAt(cur.mapId, cur.points),
    });
    cur = null;
  };
  const MOVES = new Set(['warp', 'edge', 'script', 'click', 'kill', 'retrigger']);
  const begin = (m, point) => {
    cur = {mapId: m, mapName: names.map(m), points: point ? [point] : []};
  };
  for (let i = 0; i < path.length; i++) {
    const [m, x, y] = path[i],
      notes = byStep.get(i) ?? [];
    const moves = notes.filter(n => MOVES.has(n.kind)),
      others = notes.filter(n => !MOVES.has(n.kind));
    // A warp, edge, script tile, click or defeated monster ends the step on the map being left.
    if (moves.length) flush(moves);
    else if (cur && cur.mapId !== m) flush();
    if (!cur) begin(m);
    cur.points.push([x, y]);
    // Picking up a key or opening a door ends the step where the player stands.
    if (others.length) {
      flush(others);
      begin(m, [x, y]);
      continue;
    }
    if (cur.points.length >= MAX_STEP_TILES && i < path.length - 1) {
      flush();
      begin(m, [x, y]);
    }
  }
  // The end: the reward tile or the reward room.
  const end = detail.end,
    finish = detail.partial
      ? 'This is the quest’s entrance. The rest of the way could not be worked out from the maps yet, so you are on your own from here.'
      : end?.kind === 'tile'
        ? `Step onto the tile at (${end.x}, ${end.y}) to claim the reward and complete the quest.`
        : end?.kind === 'zone'
          ? `Enter ${end.zone || 'the room'} to complete the quest.`
          : 'You have reached the quest.';
  if (cur && (cur.points.length > 1 || !steps.length)) flush();
  const last = steps.at(-1);
  if (last) {
    last.text = `${last.text} ${finish}`.trim();
    if (end && last.mapId === end.mapId) last.marks.push({x: end.x, y: end.y, kind: 'goal'});
  }
  return steps;
}
