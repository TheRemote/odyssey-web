// The inspector: vocabularies (original editor captions) (inspector.mjs wires the page).

const OBJECT_TYPES = [
  'None',
  'Weapon',
  'Shield',
  'Armor',
  'Helmet',
  'Potion',
  'Money',
  'Key',
  'Ring',
  'Guild deed',
  'Projectile weapon',
  'Ammo',
];

const OBJECT_DATA = {
  1: ['Durability (HP/10)', 'Strength'],
  2: ['Durability (HP/10)', '+Defense', '+Magic defense'],
  3: ['Durability (HP/10)', '+Defense', '+Magic defense'],
  4: ['Durability (HP/10)', '+Defense', '+Magic defense'],
  5: ['Potion type', 'Value'],
  7: ['Unlimited use (0 = consumed)'],
  8: ['Ring type', 'Durability / 10', 'Modifier'],
  10: ['Strength', 'Ammo object', 'Ammo object 2', 'Ammo object 3'],
  11: ['Bonus', 'Max', 'Projectile type'],
};

const POTION = ['Gives HP', 'Takes HP', 'Gives mana', 'Takes mana', 'Gives energy', 'Takes energy'],
  RING = ['Attack', 'Defense', 'Magic defense'];

const OBJECT_FLAGS = [
  "Can't repair",
  'Indestructible',
  'Undroppable',
  'Two handed',
  "Can't bank",
  'Locked',
  "Can't trade",
];

const MONSTER_FLAGS = [
  'Guard (only criminals)',
  'Supersight',
  'Runner',
  'Friendly',
  'Elite',
  'Fast hit',
  'Attacks monsters',
  'Flag 7',
];

const NPC_FLAGS = ['Banker', 'Can repair', 'Can sell to'];

const CLASSES = ['Knight', 'Mage', 'Rogue', 'Cleric'];

const MOD_TYPES = {
  8: 'Max HP',
  9: 'Max energy',
  10: 'Max mana',
  11: 'Damage',
  12: 'Defense',
  13: 'Magic defense',
};

const MAP_FLAGS = [
  'Friendly',
  'Indoors',
  'Always dark',
  'Monsters start on map',
  'Double monsters',
  "Can't attack monsters",
  'Anyone can fight (PK)',
  'Arena',
];

const MAP_FLAGS2 = [
  'Raining (original)',
  'Snowing (original)',
  "Don't reset",
  'Weather override',
  'Weather override',
  'Weather override',
  'Weather override',
  'Flag 7',
];

const ATT_NAMES = {
  0: 'None',
  1: 'Wall',
  2: 'Warp',
  3: 'Key door',
  4: 'Door',
  5: 'Keep',
  6: 'No attack',
  7: 'Object',
  8: 'Touch plate',
  9: 'Damage',
  10: 'No monster',
  11: 'Script',
  12: 'Click',
  13: 'Fish',
  14: 'Ore',
  15: 'Wall (arrows pass)',
  16: 'Tree',
  17: 'Directional wall',
  18: 'Display sprite',
  19: 'Light',
  20: 'Light dampening',
  21: 'Display object',
  22: 'Outdoor light',
  23: 'Quest',
};

// World maps (docs/world-merge.md): the original 12x12 maps stitched into one scrolling
// map. Tiles are kept as 12x12 chunks of packed tiles (public/world-map.mjs packTile);
// zones, NPC placements, spawn areas and edges are rectangles/points over the map.
const LAYERS = [
  ['ground', 'Ground'],
  ['ground2', 'Ground 2'],
  ['bg1', 'Background 1'],
  ['bg2', 'Background 2'],
  ['fg1', 'Foreground 1'],
  ['fg2', 'Foreground 2'],
  ['att', 'Attribute'],
  ['att2', 'Attribute 2'],
];

export {
  ATT_NAMES,
  CLASSES,
  LAYERS,
  MAP_FLAGS,
  MAP_FLAGS2,
  MOD_TYPES,
  MONSTER_FLAGS,
  NPC_FLAGS,
  OBJECT_DATA,
  OBJECT_FLAGS,
  OBJECT_TYPES,
  POTION,
  RING,
};
