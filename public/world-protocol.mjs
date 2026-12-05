// Targeted wire events hydrate the existing renderer model; no gameplay runs here.
const components = {
  'player.attributes': 'state',
  'inventory.meta': 'inventory',
  'bank.meta': 'bank',
  'combat.meta': 'combat',
  identity: 'identity',
  character: 'character',
  appearance: 'appearance',
  shop: 'shop',
  repair: 'repair',
  spells: 'spells',
  skills: 'skills',
  access: 'access',
  death: 'death',
  guild: 'guild',
  outdoorLight: 'outdoorLight',
  spriteOverride: 'spriteOverride',
  projectileEffect: 'projectileEffect',
  zone: 'zone',
  questState: 'questState',
  npcs: 'npcs',
  party: 'party',
  clock: 'clock',
  nextEvent: 'nextEvent',
};
const lists = {
  projectile: ['projectiles', 'id'],
  player: ['players', 'id'],
  monster: ['combat', 'monsters', 'instanceId'],
  'inventory.slot': ['inventory', 'items', 'slot'],
  'bank.slot': ['bank', 'items', 'slot'],
  ground: ['groundItems', 'key'],
};
function safe(path) {
  if (!Array.isArray(path) || path.some(k => ['__proto__', 'prototype', 'constructor'].includes(String(k))))
    throw new Error('Invalid world field path.');
  return path;
}
function edit(root, delta) {
  for (const {path, value} of delta.set ?? []) {
    safe(path);
    if (!path.length) {
      root = structuredClone(value);
      continue;
    }
    let target = root;
    for (const key of path.slice(0, -1)) target = target[key] ??= typeof key === 'number' ? [] : {};
    target[path.at(-1)] = structuredClone(value);
  }
  for (const path of delta.unset ?? []) {
    safe(path);
    let target = root;
    for (const key of path.slice(0, -1)) target = target?.[key];
    if (target) delete target[path.at(-1)];
  }
  return root;
}
function merge(target, event) {
  if (!target) throw new Error('World entity missing; resynchronization required.');
  Object.assign(target, event.changes);
  for (const key of event.unset ?? []) delete target[key];
}
export function reduceWorldEvents(previous, events) {
  // Copy on write: the sections the events change are copied, the rest shared with the previous
  // state (the whole state was copied for every batch - in a crowd, dozens of times a second).
  const value = {...previous},
    owned = new Set();
  const own = key => {
    if (!owned.has(key)) {
      owned.add(key);
      if (value[key] != null && typeof value[key] === 'object') value[key] = structuredClone(value[key]);
    }
    return value[key];
  };
  Object.assign(value, {
    ok: true,
    event: 'state',
    message: '',
    notices: [],
    tells: [],
    mapChat: [],
    floatTexts: [],
    visualEffects: [],
    monsterAttacks: [],
    actorEvent: null,
    actorActions: [],
    moveStep: null,
  });
  for (const event of events) {
    if (event.type === 'map.enter') {
      value.mapRef = event.ref;
      value.players = [];
      value.groundItems = [];
      own('combat');
      value.combat = {...value.combat, monsters: []};
      value.ordinaryDoors = [];
      value.unlockedDoors = [];
      value.projectileEffect = null;
      value.projectiles = [];
      continue;
    }
    if (['player.move', 'player.resources'].includes(event.type)) {
      merge(event.id === value.self ? own('state') : own('players').find(p => p.id === event.id), event);
      continue;
    }
    if (event.type === 'command.result') {
      const {type, id, notices, ...result} = event;
      Object.assign(value, result);
      if (Array.isArray(notices)) value.notices.push(...notices.map(n => structuredClone(n)));
      continue;
    }
    if (event.type === 'notice') {
      value.notices.push(structuredClone(event.notice));
      continue;
    }
    if (event.type === 'message') {
      Object.assign(value, {event: event.event ?? 'message', message: event.message, ok: event.ok});
      continue;
    }
    if (event.type === 'player.inspect') {
      value.inspection = structuredClone(event.inspection);
      continue;
    }
    if (event.type === 'chat.public') {
      value.mapChat.push(structuredClone(event.message));
      continue;
    }
    if (event.type === 'chat.tell') {
      value.tells.push(structuredClone(event.message));
      continue;
    }
    if (event.type === 'float.text') {
      value.floatTexts.push(event.event);
      continue;
    }
    if (event.type === 'visual.effect') {
      value.visualEffects.push(event.event);
      continue;
    }
    if (event.type === 'monster.attack') {
      value.monsterAttacks.push(event.event);
      continue;
    }
    if (event.type === 'actor.attack') {
      value.actorActions.push(event);
      if (event.id === value.self)
        value.actorEvent = event.kind === 'skill' ? 'player-skill' : 'player-hit-monster';
      continue;
    }
    if (event.type === 'door.open' || event.type === 'door.close') {
      const key = event.kind === 'ordinary' ? 'ordinaryDoors' : 'unlockedDoors';
      value[key] = (value[key] ?? []).filter(k => k !== event.key);
      if (event.type === 'door.open') value[key].push(event.key);
      continue;
    }
    const split = event.type.lastIndexOf('.'),
      name = event.type.slice(0, split),
      action = event.type.slice(split + 1);
    if (components[name]) {
      const key = components[name];
      if (action === 'clear') value[key] = null;
      else if (action === 'update') {
        own(key);
        value[key] = edit(value[key], event);
        if (['inventory.meta', 'bank.meta'].includes(name)) value[key].items ??= [];
        if (name === 'combat.meta') value[key].monsters ??= [];
      } else throw new Error('Invalid component event.');
      continue;
    }
    if (lists[name]) {
      const path = lists[name].slice(0, -1),
        key = lists[name].at(-1);
      own(path[0]);
      let parent = value;
      for (const part of path.slice(0, -1)) parent = parent[part] ??= {};
      const field = path.at(-1),
        items = (parent[field] ??= []);
      if (action === 'leave') parent[field] = items.filter(i => i[key] !== event.id);
      else if (action === 'enter') {
        if (items.some(i => i[key] === event.entity[key])) throw new Error('Duplicate world entity.');
        items.splice(event.at ?? items.length, 0, structuredClone(event.entity));
        if (name === 'projectile' && event.entity.phase === 'travel')
          value.actorActions.push({id: event.entity.owner, kind: 'cast'});
      } else if (action === 'update')
        merge(
          items.find(i => i[key] === event.id),
          event,
        );
      else throw new Error('Invalid entity event.');
      continue;
    }
    // An event this page does not know (a newer server): skip it rather than drop the connection.
    console.warn(`Unknown world event skipped: ${event.type}`);
  }
  if (Array.isArray(value.projectiles))
    value.projectileEffect = value.projectiles.find(p => p.owner === value.self) ?? null;
  return value;
}
