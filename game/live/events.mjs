// Browser transport adaptation of original entity/slot/resource messages.
// Input is the sanitized recipient view, never sessions or runtime records.
// Numbers, strings and the like compare directly; only objects and arrays need their text (the
// text of every field of every entity, both sides, on every tick was most of a busy server's work).
// (compared in place: the JSON text of both sides was two strings made per field per entity)
function equal(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equal(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  let n = 0;
  for (const k in a) {
    if (!Object.hasOwn(a, k)) continue;
    // (JSON leaves out undefined fields: they count as absent)
    if (a[k] === undefined) {
      if (b[k] !== undefined) return false;
      continue;
    }
    n++;
    if (!Object.hasOwn(b, k) || !equal(a[k], b[k])) return false;
  }
  for (const k in b) if (Object.hasOwn(b, k) && b[k] !== undefined) n--;
  return n === 0;
}
const omit = (v, key) => (v == null ? v : Object.fromEntries(Object.entries(v).filter(([k]) => k !== key)));
// Plain loops, nothing made unless something changed (this runs for every entity of every view
// that changed: the arrays and objects it built each time showed in the server's profile).
function change(before = {}, after = {}) {
  let changes = null,
    unset = null;
  before ??= {};
  for (const key in after)
    if (Object.hasOwn(after, key) && !equal(after[key], before[key])) (changes ??= {})[key] = after[key];
  for (const key in before)
    if (Object.hasOwn(before, key) && !Object.hasOwn(after, key)) (unset ??= []).push(key);
  return changes ? (unset ? {changes, unset} : {changes}) : unset ? {unset} : {};
}
function fields(before, after, path = [], set = [], unset = []) {
  if (equal(before, after)) return {set, unset};
  if (after !== null && typeof after === 'object') {
    if (before === null || typeof before !== 'object' || Array.isArray(before) !== Array.isArray(after))
      set.push({path, value: Array.isArray(after) ? [] : {}});
    for (const key of Object.keys(after)) fields(before?.[key], after[key], [...path, key], set, unset);
    for (const key of Object.keys(before ?? {})) if (!Object.hasOwn(after, key)) unset.push([...path, key]);
    if (Array.isArray(after) && before?.length !== after.length)
      set.push({path: [...path, 'length'], value: after.length});
  } else set.push({path, value: after});
  return {set, unset};
}
function component(events, type, before, after) {
  if (equal(before, after)) return;
  if (after == null) {
    events.push({type: `${type}.clear`});
    return;
  }
  const delta = fields(before, after);
  events.push({type: `${type}.update`, ...delta});
}
function entities(events, type, before = [], after = [], key = 'id') {
  const old = new Map(before.map(v => [v[key], v])),
    next = new Map(after.map(v => [v[key], v]));
  for (const id of old.keys()) if (!next.has(id)) events.push({type: `${type}.leave`, id});
  for (const [at, entity] of after.entries()) {
    const id = entity[key];
    if (!old.has(id)) {
      events.push({type: `${type}.enter`, entity, at});
      continue;
    }
    const delta = change(old.get(id), entity);
    if (Object.keys(delta).length) events.push({type: `${type}.update`, id, ...delta});
  }
}
// changed: the view's sections (its top-level keys) that differ from before, when the caller knows
// (the sender compares each section's text): the rest are not diffed at all - the inventory, bank,
const MOVE_KEYS = ['mapId', 'x', 'y', 'direction'],
  RESOURCE_KEYS = ['hp', 'maxHp', 'mana', 'maxMana', 'energy', 'maxEnergy'],
  // (made once: a fresh array of both lists was built for every state field of every send)
  moveOrResource = new Set([...MOVE_KEYS, ...RESOURCE_KEYS]);
// ground and every entity list were walked and indexed on every send though most had not changed.
export function worldEvents(before, after, changed = null) {
  const events = [];
  const changedMap = !equal(before.mapRef, after.mapRef);
  if (changedMap) changed = null;
  const diff = key => !changed || changed.has(key);
  if (changedMap) {
    events.push({type: 'map.enter', ref: after.mapRef});
    before = {
      ...before,
      players: [],
      groundItems: [],
      combat: {...before.combat, monsters: []},
      ordinaryDoors: [],
      unlockedDoors: [],
    };
  }
  const moveKeys = MOVE_KEYS,
    resourceKeys = RESOURCE_KEYS;
  for (const [type, keys] of diff('state')
    ? [
        ['player.move', moveKeys],
        ['player.resources', resourceKeys],
      ]
    : []) {
    const delta = change(
      Object.fromEntries(keys.filter(k => Object.hasOwn(before.state, k)).map(k => [k, before.state[k]])),
      Object.fromEntries(keys.filter(k => Object.hasOwn(after.state, k)).map(k => [k, after.state[k]])),
    );
    if (Object.keys(delta).length) events.push({type, id: after.self, ...delta});
  }
  if (diff('state'))
    component(
      events,
      'player.attributes',
      Object.fromEntries(Object.entries(before.state).filter(([k]) => !moveOrResource.has(k))),
      Object.fromEntries(Object.entries(after.state).filter(([k]) => !moveOrResource.has(k))),
    );
  if (diff('inventory'))
    component(events, 'inventory.meta', omit(before.inventory, 'items'), omit(after.inventory, 'items'));
  if (diff('bank')) component(events, 'bank.meta', omit(before.bank, 'items'), omit(after.bank, 'items'));
  if (diff('combat'))
    component(events, 'combat.meta', omit(before.combat, 'monsters'), omit(after.combat, 'monsters'));
  if (diff('players')) entities(events, 'player', before.players, after.players);
  if (diff('combat'))
    entities(events, 'monster', before.combat?.monsters, after.combat?.monsters, 'instanceId');
  if (diff('inventory'))
    entities(events, 'inventory.slot', before.inventory?.items, after.inventory?.items, 'slot');
  if (after.bank && diff('bank')) entities(events, 'bank.slot', before.bank?.items, after.bank.items, 'slot');
  if (diff('groundItems')) entities(events, 'ground', before.groundItems, after.groundItems, 'key');
  if (diff('projectiles')) entities(events, 'projectile', before.projectiles, after.projectiles);
  for (const key of [
    'identity',
    'character',
    'appearance',
    'shop',
    'repair',
    'spells',
    'skills',
    'access',
    'death',
    'guild',
    'outdoorLight',
    'spriteOverride',
    'zone',
    'npcs',
    'questState',
    'party',
    'clock',
    'nextEvent',
    ...(Array.isArray(after.projectiles) ? [] : ['projectileEffect']),
  ])
    if (diff(key)) component(events, key, before[key], after[key]);
  for (const [kind, key] of [
    ['ordinary', 'ordinaryDoors'],
    ['key', 'unlockedDoors'],
  ]) {
    if (!diff(key)) continue;
    const previous = new Set(before[key] ?? []),
      next = new Set(after[key] ?? []);
    for (const value of previous) if (!next.has(value)) events.push({type: 'door.close', kind, key: value});
    for (const value of next) if (!previous.has(value)) events.push({type: 'door.open', kind, key: value});
  }
  return events;
}
export function resultEvents(result = {}, commandId = null) {
  const events = [];
  if (commandId !== null) {
    const event = {
      type: 'command.result',
      id: commandId,
      ok: result?.ok !== false,
      event: result?.event ?? 'ack',
    };
    for (const key of ['message', 'notices', 'damage', 'experience', 'moveStep', 'actorEvent'])
      if (result?.[key] !== undefined) event[key] = result[key];
    events.push(event);
  } else {
    if (result?.message || ['death', 'resurrect', 'damaged'].includes(result?.event))
      events.push({
        type: 'message',
        event: result.event,
        message: result.message ?? '',
        ok: result.ok !== false,
      });
    for (const notice of result?.notices ?? []) events.push({type: 'notice', notice});
  }
  return events;
}
