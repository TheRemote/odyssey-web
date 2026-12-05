// The original World options: the one Data row the server's frmOptions edited
// ("Odyssey Server Options"), exported to data/game/world-options.json with the
// original field names. Staff edit them in /inspector; the server applies an edit
// to the live world at once (frmOptions btnOk_Click: SendServerOptions and
// CalculateStats for everyone online).
const LONG = 2147483647;
const num = (key, label, min, max, group, note = '') => ({key, label, kind: 'number', min, max, group, note});
const object = (key, label, group, note = '') => ({
  key,
  label,
  kind: 'object',
  min: 0,
  max: 65535,
  group,
  note,
});
const text = (key, label, group, note = '') => ({key, label, kind: 'text', max: 255, group, note});

export const WORLD_GROUPS = Object.freeze([
  'General',
  'Character stats',
  'Guilds',
  'Money and skills',
  'Start locations',
  'Starting objects',
  'Not used',
]);
export const WORLD_FIELDS = Object.freeze([
  text('MOTD', 'Message of the day', 'General', 'Shown when a player joins (also /god motd).'),
  num(
    'MaxLevel',
    'Maximum level',
    1,
    255,
    'General',
    'Stats scale to this level; higher levels are lowered to it.',
  ),
  num(
    'DeathTime',
    'Death time (seconds)',
    1,
    255,
    'General',
    'How long a dead player waits before waking at a start location.',
  ),
  num(
    'ObjResetTime',
    'Object reset time (ms)',
    30000,
    LONG,
    'General',
    'How long dropped objects stay on the ground.',
  ),
  num(
    'StatStrength',
    'Damage (Strength)',
    0,
    255,
    'Character stats',
    "Added to every player's melee damage.",
  ),
  num(
    'StatConcentration',
    'Magic damage (Concentration)',
    0,
    255,
    'Character stats',
    'Added to player magic damage.',
  ),
  num(
    'StatEndurance',
    'HP regeneration (Endurance)',
    0,
    255,
    'Character stats',
    'HP regained per regeneration tick.',
  ),
  num(
    'StatIntelligence',
    'Mana regeneration (Intelligence)',
    0,
    255,
    'Character stats',
    'Mana regained per regeneration tick.',
  ),
  num(
    'StatConstitution',
    'Constitution (max HP)',
    0,
    255,
    'Character stats',
    "Added to every player's maximum HP.",
  ),
  num(
    'StatStamina',
    'Stamina (max energy)',
    0,
    255,
    'Character stats',
    "Added to every player's maximum energy.",
  ),
  num('StatWisdom', 'Wisdom (max mana)', 0, 255, 'Character stats', "Added to every player's maximum mana."),
  num('GuildJoinLevel', 'Join guild level', 0, 255, 'Guilds'),
  num('GuildJoinPrice', 'Join guild cost', 0, LONG, 'Guilds'),
  num('GuildNewLevel', 'New guild level', 0, 255, 'Guilds'),
  num('GuildNewPrice', 'New guild cost', 0, LONG, 'Guilds'),
  num('GuildMaxMembers', 'Max guild members', 1, 20, 'Guilds', 'A guild has 20 member slots.'),
  num('GuildUpkeepMembers', 'Upkeep per member (daily)', 0, LONG, 'Guilds'),
  num('GuildUpkeepSprite', 'Upkeep for a sprite (daily)', 0, LONG, 'Guilds'),
  object(
    'ObjMoney',
    'Money object',
    'Money and skills',
    'The coin object for shops, banks, guilds and repairs.',
  ),
  object('ObjSmallFish', 'Small fish', 'Money and skills', 'Fishing reward, 60% of catches.'),
  object('ObjMediumFish', 'Medium fish', 'Money and skills', 'Fishing reward, 30%.'),
  object('ObjLargeFish', 'Large fish', 'Money and skills', 'Fishing reward, 10%.'),
  object('ObjLumber', 'Lumber', 'Money and skills', 'Lumberjacking reward (1, 3 or 5).'),
  object('ObjLowOre', 'Low ore', 'Money and skills', 'Mining reward, 60%.'),
  object('ObjMedOre', 'Medium ore', 'Money and skills', 'Mining reward, 30%.'),
  object('ObjHighOre', 'High ore', 'Money and skills', 'Mining reward, 10%.'),
  ...[0, 1, 2, 3, 4].flatMap(i => [
    num(
      `StartLocationMap${i}`,
      `Location ${i}: map`,
      1,
      3000,
      'Start locations',
      i === 0
        ? 'New characters start here.'
        : i === 2
          ? 'Players up to level 15 always wake here.'
          : i === 4
            ? 'Kept as in the original (respawns use locations 0–3).'
            : '',
    ),
    // World coordinates (docs/world-merge.md): any position on the (stitched) map.
    num(`StartLocationX${i}`, `Location ${i}: X`, 0, 65535, 'Start locations'),
    num(`StartLocationY${i}`, `Location ${i}: Y`, 0, 65535, 'Start locations'),
    text(
      `StartLocationMessage${i}`,
      `Location ${i}: message`,
      'Start locations',
      'Shown when a player wakes there.',
    ),
  ]),
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(i => [
    object(
      `StartingObj${i}`,
      `Bag slot ${i}: object`,
      'Starting objects',
      i === 1 ? 'Given to every new character (0 = none).' : '',
    ),
    num(
      `StartingObjVal${i}`,
      `Bag slot ${i}: amount`,
      0,
      32000,
      'Starting objects',
      i === 1 ? 'Used for money; weapons and armour start at full durability.' : '',
    ),
  ]),
  num(
    'MapResetTime',
    'Map reset time (ms)',
    0,
    LONG,
    'Not used',
    'Stored, but the original server never used it.',
  ),
  num(
    'BackupInterval',
    'Backup interval (minutes)',
    0,
    LONG,
    'Not used',
    'The web server saves continuously instead.',
  ),
  num(
    'ServerPort',
    'Server port',
    0,
    65535,
    'Not used',
    'The web server listens on its own configured port.',
  ),
  num(
    'Cost_Per_Durability',
    'Repair cost per durability',
    0,
    32767,
    'Not used',
    'The original repair price formula ignores these (it was commented out).',
  ),
  num('Cost_Per_Strength', 'Repair cost per strength', 0, 32767, 'Not used'),
  num('Cost_Per_Modifier', 'Repair cost per modifier', 0, 32767, 'Not used'),
]);

// Validates a full options object. objects: Map of object id -> object (to check ids).
// Returns {ok:true,options} or {ok:false,errors:[{key,message}]}.
export function validateWorldOptions(input, {objects} = {}) {
  const errors = [],
    options = {};
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return {ok: false, errors: [{key: '', message: 'Options must be an object.'}]};
  const unknown = Object.keys(input).filter(k => !WORLD_FIELDS.some(f => f.key === k));
  for (const key of unknown) errors.push({key, message: `Unknown option ${key}.`});
  for (const f of WORLD_FIELDS) {
    const v = input[f.key];
    if (f.kind === 'text') {
      if (typeof v !== 'string' || v.length > f.max || /[^\x20-\x7e]/.test(v))
        errors.push({key: f.key, message: `${f.label}: up to ${f.max} plain characters.`});
      else options[f.key] = v;
      continue;
    }
    if (!Number.isInteger(v) || v < f.min || v > f.max) {
      errors.push({key: f.key, message: `${f.label}: a whole number from ${f.min} to ${f.max}.`});
      continue;
    }
    if (f.kind === 'object' && v > 0 && objects && !objects.has(v)) {
      errors.push({key: f.key, message: `${f.label}: there is no object ${v}.`});
      continue;
    }
    options[f.key] = v;
  }
  if (!errors.length && objects) {
    // Coins must stack (banks, shops and guilds count them), so the money object is a Money-type object.
    if (!(options.ObjMoney > 0) || objects.get(options.ObjMoney)?.type !== 6)
      errors.push({key: 'ObjMoney', message: 'Money object: choose an object of type Money.'});
  }
  return errors.length ? {ok: false, errors} : {ok: true, options};
}
export const startLocations = o =>
  [0, 1, 2, 3, 4].map(i => ({
    mapId: o[`StartLocationMap${i}`],
    x: o[`StartLocationX${i}`],
    y: o[`StartLocationY${i}`],
    message: o[`StartLocationMessage${i}`],
  }));
export const startingObjects = o =>
  [1, 2, 3, 4, 5, 6, 7, 8]
    .map(i => ({slot: i, objectId: o[`StartingObj${i}`], value: o[`StartingObjVal${i}`]}))
    .filter(s => s.objectId > 0);
