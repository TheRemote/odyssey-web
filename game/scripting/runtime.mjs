import {inBounds} from '../world/map.mjs';
import {parse, ScriptDiagnostic} from './language.mjs';
// Windows-1252 text (the original's ANSI strings): ASCII, Latin-1 and the 27 extra letters.
const CP1252_EXTRA =
  '\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178';
const ansiChar = ch => ch <= '\xff' || CP1252_EXTRA.includes(ch);
const ansiText = s => [...s].every(ansiChar);
import {registerExpansion} from './natives.mjs';
import {contextBag} from './bag.mjs';
// Shared by authoritative adapters staging more than one script callback.
export {commit as commitScriptContext};
const upper = s => s.toUpperCase();
const LONG_MIN = -2147483648,
  LONG_MAX = 2147483647;
class ScriptExecutionError extends ScriptDiagnostic {
  constructor(message, node, sourceName) {
    super(message, node?.loc ?? {line: 1, column: 1, offset: 0}, sourceName);
    this.name = 'ScriptExecutionError';
  }
}
// MBSC LONG arithmetic wraps in 32-bit two's complement (ADD/SUB/IMUL,
// Definitions.cpp:168-208); every value in this interpreter is already a
// wrapped 32-bit integer. Non-integers mean implicit coercion, which is
// rejected explicitly rather than invented.
const wrap32 = v => {
  if (!Number.isInteger(v)) throw new Error('Expected LONG (implicit coercion unverified)');
  return v | 0;
};
// IMUL keeps the low 32 bits; 16-bit-safe exact product via BigInt.
const mul32 = (a, b) => {
  const r = (BigInt(a) * BigInt(b)) & 0xffffffffn;
  return Number(r < 0x80000000n ? r : r - 0x100000000n);
};
// Numeric literals load through atol/_strtoi32, which saturates out-of-range
// decimal text (Definitions.cpp:878; Compiler.cpp:972-981 stores the raw text).
const literal32 = text => {
  const v = parseInt(text, 10);
  return v > LONG_MAX ? LONG_MAX : v < LONG_MIN ? LONG_MIN : v;
};
function long(value) {
  if (!Number.isInteger(value) || value < LONG_MIN || value > LONG_MAX) throw new Error('Expected LONG');
  return value;
}
// LetStatement type check: exact match, else "cannot convert type"
// (Definitions.cpp:1611-1619).
function typed(value, type) {
  if (type === 'LONG') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < LONG_MIN || value > LONG_MAX)
      throw new Error(
        `Cannot convert type '${typeof value === 'string' ? 'STRING' : 'LONG'}' to type 'LONG' (Definitions.cpp:1611-1619)`,
      );
    return value;
  }
  if (type === 'STRING') {
    if (typeof value !== 'string')
      throw new Error("Cannot convert type 'LONG' to type 'STRING' (Definitions.cpp:1611-1619)");
    return value;
  }
  throw new Error(`Expected ${type}`);
}
// A script's view of a large shared table (every online player, every monster area): each entry
// is copied the first time the script reads it - copying all of them for every hook was most of a
// zone crossing's cost with many players online. LAZY holds what was copied (or set) for commit.
const LAZY = Symbol('lazy staging');
function lazyTable(live, copy) {
  const staged = {},
    state = {copied: new Map(), live};
  Object.defineProperty(staged, LAZY, {value: state});
  for (const key of Object.keys(live))
    Object.defineProperty(staged, key, {
      enumerable: true,
      configurable: true,
      get() {
        const value = copy(key, live[key]);
        state.copied.set(key, value);
        Object.defineProperty(staged, key, {value, writable: true, enumerable: true, configurable: true});
        return value;
      },
      set(value) {
        state.copied.set(key, value);
        Object.defineProperty(staged, key, {value, writable: true, enumerable: true, configurable: true});
      },
    });
  return staged;
}
// Session data copied for a script, without its links to the shared monster areas (they stay the
// staged lazy table's): the copy is re-linked to it as the live session is to the live table.
function copySession(s, monsterMaps, parameters, timers) {
  if (!s?.combat) return structuredClone(s);
  const {maps: liveMaps, parameters: _p, monsters: liveMonsters, ...combat} = s.combat;
  // The area whose monsters the session's list is (by identity: right after a border crossing
  // areaId already names the new area while the list is still the old one's - re-linking by areaId
  // merged the new area's monsters over the old ones and lost them).
  const monsterArea =
    liveMaps?.[s.combat.areaId]?.monsters === liveMonsters
      ? s.combat.areaId
      : liveMaps
        ? Object.keys(liveMaps).find(k => liveMaps[k]?.monsters === liveMonsters)
        : undefined;
  const copy = structuredClone({...s, combat: {...combat, ...(timers ? {runtimeTimers: undefined} : {})}});
  copy.combat.maps = monsterMaps;
  copy.combat.parameters = parameters;
  if (timers) copy.combat.runtimeTimers = timers;
  Object.defineProperty(copy.combat, 'monsters', {
    enumerable: true,
    configurable: true,
    get() {
      const v =
        monsterArea !== undefined && monsterMaps?.[monsterArea]
          ? monsterMaps[monsterArea].monsters
          : structuredClone(liveMonsters ?? []);
      Object.defineProperty(copy.combat, 'monsters', {
        value: v,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      return v;
    },
    set(v) {
      Object.defineProperty(copy.combat, 'monsters', {
        value: v,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
  });
  return copy;
}
function commit(target, staged, field = '') {
  // (the same object: nothing to merge - a script's ground maps it left alone are the live ones)
  if (target === staged) return;
  // A lazily staged table: only what the script read (or set) is merged back; what it never
  // touched is still the live entry.
  const lazy = staged && staged[LAZY];
  if (lazy) {
    for (const key of Object.keys(target)) if (!Object.hasOwn(staged, key)) delete target[key];
    // (entries the script added: new monster areas, new players)
    for (const key of Object.keys(staged))
      if (!Object.hasOwn(lazy.live, key) && !lazy.copied.has(key)) lazy.copied.set(key, staged[key]);
    for (const [key, value] of lazy.copied) {
      if (target[key] && typeof target[key] === 'object' && value && typeof value === 'object')
        commit(target[key], value, key);
      else target[key] = structuredClone(value);
    }
    return;
  }
  // Original map actors are stable indexed VB structs, not array positions.
  // Preserve those aliases when a staged hook retires/replaces/spawns slots.
  if (
    field === 'monsters' &&
    Array.isArray(target) &&
    Array.isArray(staged) &&
    [...target, ...staged].every(m => m && Number.isInteger(m.index) && Number.isInteger(m.monsterId))
  ) {
    const old = new Map(target.map(m => [m.index, m])),
      present = new Set(staged.map(m => m.index));
    for (const m of target) if (!present.has(m.index)) m.monsterId = 0;
    const result = staged.map(m => {
      const previous = old.get(m.index);
      if (previous) {
        commit(previous, m);
        return previous;
      }
      return structuredClone(m);
    });
    target.splice(0, target.length, ...result);
    return;
  }
  for (const key of Object.keys(target)) if (!Object.hasOwn(staged, key)) delete target[key];
  for (const [key, v] of Object.entries(staged)) {
    if (
      v &&
      typeof v === 'object' &&
      target[key] &&
      typeof target[key] === 'object' &&
      Array.isArray(v) === Array.isArray(target[key])
    )
      commit(target[key], v, key);
    else target[key] = structuredClone(v);
  }
  if (Array.isArray(target)) target.length = staged.length;
}
const PLAYER_FIRST = new Set(['PLAYER', 'INDEX', 'ATTACKER']);
// A player-first native may act only on the record its context belongs to.
function authority(c, p) {
  if (!Number.isInteger(p) || p < 1 || p !== c.playerId)
    throw new Error('Player authority/context unavailable');
}
export function createGameRegistry(
  catalog,
  {
    affixes = null,
    world = null,
    maps = null,
    characters = null,
    monsterCatalog = null,
    bank = null,
    ground = null,
    guilds = null,
    magicName,
  } = {},
) {
  const objects = new Map(catalog.objects.map(o => [o.id, o]));
  const bindings = new Map();
  const add = (name, fn) => bindings.set(upper(name), fn);
  // mbsc.inc:10 -> FunctionTable58 -> modScript.bas:199-201 GetAbs.
  // Abs(LONG_MIN) cannot fit the handler's signed LONG return value.
  add('Abs', ([v]) => {
    if (v === LONG_MIN) throw new Error('Abs LONG overflow');
    return v < 0 ? -v : v;
  });
  // mbsc.inc:12 / FunctionTable175 -> modScript.bas:1717-1721.
  // VB floating division assigned to LONG rounds nearest, ties to even.
  add('Divide', ([a, b]) => {
    if (b === 0) return 0;
    const quotient = a / b,
      lower = Math.floor(quotient),
      fraction = quotient - lower;
    const result = fraction < 0.5 ? lower : fraction > 0.5 ? lower + 1 : lower % 2 === 0 ? lower : lower + 1;
    if (result < LONG_MIN || result > LONG_MAX) throw new Error('Divide LONG overflow');
    return result === 0 ? 0 : result;
  });
  // Original Server/modScript.bas:617-628: VB's ANSI (Windows-1252) upper case, letter by
  // letter (é -> É, š -> Š); a letter with no single upper-case form (ß, µ) stays as it is.
  const ascii = s =>
    [...s]
      .map(ch => {
        const u = ch.toUpperCase();
        return u.length === 1 && ansiChar(u) ? u : ch;
      })
      .join('');
  // mbsc.inc:115 / FunctionTable105 -> modScript.bas:1047-1051.
  add('GetObjectType', ([id]) => {
    // Out-of-range or unused object records are zeroed in the original.
    const object = objects.get(id);
    if (!object) return 0;
    if (!Number.isInteger(object.type) || object.type < 0 || object.type > 255)
      throw new Error('Invalid/missing object type context');
    return object.type;
  });
  // mbsc.inc:113 / FunctionTable103 -> modScript.bas:1033-1037.
  add('GetObjectName', ([id]) => {
    const object = objects.get(id);
    if (!object) return '';
    if (typeof object.name !== 'string') throw new Error('Invalid/missing object name context');
    return object.name;
  });
  // mbsc.inc:5 / FunctionTable174 -> modScript.bas:1815-1819.
  // Original decodes ANSI bytes before Len; only non-NUL ASCII is evidenced here.
  add('StrLen', ([text]) => {
    // eslint-disable-next-line no-control-regex -- ASCII without NUL
    if (/[^\x01-\x7f]/.test(text)) throw new Error('StrLen ANSI context unavailable outside non-NUL ASCII');
    return text.length;
  });
  add('StrCmp', ([a, b]) => (ascii(a) === ascii(b) ? -1 : 0));
  add('StrCat', ([a, b]) => a + b);
  add('Str', ([v]) => String(v));
  add('InStr', ([a, b]) => {
    a = ascii(a);
    b = ascii(b);
    return a.length ? a.indexOf(b) + 1 : 0;
  });
  // mbsc.inc:191 / FunctionTable21 -> modScript.bas:680-684;
  // modConstants.bas:35 statPlayerAgility=30, not a derived session stat.
  add('GetPlayerAgility', ([p], c) => {
    authority(c, p);
    return 30;
  });
  // mbsc.inc:188 / FunctionTable18 -> modScript.bas:812-816.
  // World.StatStrength is Byte (modArrays.bas:388); read live (the world options can change).
  add('GetPlayerStrength', ([p], c) => {
    authority(c, p);
    const s = c.session?.state,
      strength = world?.StatStrength;
    if (Number.isInteger(strength) && strength >= 0 && strength <= 255) return strength;
    if (s && Number.isInteger(s.strength) && s.strength >= 0 && s.strength <= 255) return s.strength;
    throw new Error('Invalid/missing strength context');
  });
  // World-stat handlers read immutable server Byte fields, fall back to session stats only if world config not provided.
  const worldProvided = world !== undefined && world !== null;
  const addWorldStat = (name, field) => {
    add(name, ([p], c) => {
      authority(c, p);
      const value = worldProvided ? world[field] : undefined;
      const s = c.session?.state;
      const fieldName = field.replace('Stat', '').toLowerCase();
      if (worldProvided) {
        if (!Number.isInteger(value) || value < 0 || value > 255)
          throw new Error(`Invalid/missing ${field} world stat context`);
        return value;
      }
      if (s && Number.isInteger(s[fieldName]) && s[fieldName] >= 0 && s[fieldName] <= 255)
        return s[fieldName];
      throw new Error(`Invalid/missing ${field} world stat context`);
    });
  };
  // mbsc.inc:189 / FunctionTable19 -> modScript.bas:696-700.
  addWorldStat('GetPlayerEndurance', 'StatEndurance');
  // mbsc.inc:190 / FunctionTable20 -> modScript.bas:732-736.
  addWorldStat('GetPlayerIntelligence', 'StatIntelligence');
  // mbsc.inc:192 / FunctionTable140 -> modScript.bas:1489-1493.
  addWorldStat('GetPlayerConcentration', 'StatConcentration');
  // mbsc.inc:195 / FunctionTable143 -> modScript.bas:1508-1512.
  addWorldStat('GetPlayerWisdom', 'StatWisdom');
  // mbsc.inc:193 / FunctionTable141 -> modScript.bas:1496-1500.
  addWorldStat('GetPlayerConstitution', 'StatConstitution');
  // modScript.bas:1502-1506 / include142.
  addWorldStat('GetPlayerStamina', 'StatStamina');
  // modScript.bas GetPlayerBase<Stat>: the same world settings as GetPlayer<Stat> (agility is
  // the constant statPlayerAgility, 30); the original keeps no per-player base stats.
  for (const stat of [
    'Strength',
    'Endurance',
    'Intelligence',
    'Concentration',
    'Wisdom',
    'Constitution',
    'Stamina',
  ])
    addWorldStat(`GetPlayerBase${stat}`, `Stat${stat}`);
  add('GetPlayerBaseAgility', ([p], c) => {
    authority(c, p);
    return 30;
  });
  // mbsc.inc:24 / FunctionTable22 -> modScript.bas:686-690.
  add('GetPlayerBank', ([p], c) => {
    authority(c, p);
    if (!c.session || typeof c.session !== 'object' || Array.isArray(c.session))
      throw new Error('Missing bank context');
    const bank = c.session.bank;
    if (bank === undefined) return 0; // No bank record yet; never initialize on read.
    if (
      !bank ||
      Array.isArray(bank) ||
      !Number.isInteger(bank.balance) ||
      bank.balance < 0 ||
      bank.balance > LONG_MAX
    )
      throw new Error('Invalid bank context');
    return bank.balance;
  });
  // mbsc.inc:25 / FunctionTable23 -> modScript.bas:712-716.
  add('GetPlayerExperience', ([p], c) => {
    authority(c, p);
    const experience = c.session?.character?.experience;
    if (!Number.isInteger(experience) || experience < 0 || experience > LONG_MAX)
      throw new Error('Invalid/missing experience context');
    return experience;
  });
  // mbsc.inc:22 / FunctionTable10 -> modScript.bas:691-695.
  add('GetPlayerClass', ([p], c) => {
    authority(c, p);
    const classId = c.session?.character?.classId;
    if (!Number.isInteger(classId) || classId < 1 || classId > 4)
      throw new Error('Invalid/missing player class context');
    return classId;
  });
  // mbsc.inc:26 / FunctionTable24 -> modScript.bas:747-751.
  // inventory.level is the port's authoritative level, currently bounded1..80.
  add('GetPlayerLevel', ([p], c) => {
    authority(c, p);
    const level = c.session?.inventory?.level;
    if (!Number.isInteger(level) || level < 1 || level > 80)
      throw new Error('Invalid/missing player level context');
    return level;
  });
  // mbsc.inc:63 / FunctionTable168 -> modScript.bas:1657-1668.
  // Single-player snapshot carries facing; no simulated map broadcast.
  add('SetPlayerDirection', ([p, direction], c) => {
    authority(c, p);
    const state = c.session?.state;
    if (
      !state ||
      state.mapId !== c.mapId ||
      !Number.isInteger(c.mapId) ||
      c.mapId < 1 ||
      c.mapId > 3000 ||
      !Number.isInteger(state.direction) ||
      state.direction < 0 ||
      state.direction > 3
    )
      throw new Error('Invalid/missing direction map context');
    if (direction >= 0 && direction <= 3) state.direction = direction;
    return 0;
  });
  // Server/modScript.bas:807-825; no synthetic default position.
  // World coordinates (docs/world-merge.md): X/Y run to the world map's size.
  for (const [name, field, max] of [
    ['GetPlayerX', 'x', 65535],
    ['GetPlayerY', 'y', 65535],
    ['GetPlayerDirection', 'direction', 3],
  ])
    add(name, ([p], c) => {
      authority(c, p);
      const v = c.session?.state?.[field];
      if (!Number.isInteger(v) || v < 0 || v > max) throw new Error('Invalid/missing position context');
      return v;
    });
  const bag = c => contextBag(c, objects);
  // Equipped entries in the port's unified bag represent the original separate
  // EquippedObject array, NOT Inv. Empty/out-of-range Inv slots return zero.
  // Server/modScript.bas:737-741 and :1249-1260.
  add('GetPlayerInvObject', ([p, slot], c) => {
    authority(c, p);
    return bag(c).find(i => i.slot === slot && !i.equipped)?.objectId ?? 0;
  });
  // mbsc.inc:31 / FunctionTable29 -> modScript.bas:706-710.
  // EquipObject modServer.bas:2887-3001 maps types1..4 directly, ring8 to5.
  // Ammo/type10 equipment is not represented by this port's supported saves.
  add('GetPlayerEquipped', ([p, slot], c) => {
    authority(c, p);
    const items = bag(c);
    if (slot < 1 || slot > 6) return 0;
    const equipped = new Map();
    for (const item of items.filter(i => i.equipped)) {
      const type = objects.get(item.objectId).type,
        index = type === 8 ? 5 : type === 10 ? 1 : type === 11 ? 6 : type;
      if (![1, 2, 3, 4, 8, 10, 11].includes(type) || equipped.has(index))
        throw new Error('Unsupported/ambiguous equipment context');
      // EquippedObject(6) holds the loaded ammunition's Inv slot, not an object number.
      equipped.set(index, type === 11 ? item.slot : item.objectId);
    }
    return equipped.get(slot) ?? 0;
  });
  // mbsc.inc:30 / FunctionTable28 -> modScript.bas:742-746.
  add('GetPlayerInvValue', ([p, slot], c) => {
    authority(c, p);
    const items = bag(c);
    if (slot < 1 || slot > 20) return 0;
    const item = items.find(i => i.slot === slot && !i.equipped);
    if (!item) return 0;
    if (!Number.isInteger(item.value) || item.value < 0 || item.value > LONG_MAX)
      throw new Error('Invalid inventory value context');
    return item.value;
  });
  // mbsc.inc / FunctionTable47 -> modScript.bas:436-472; FindInvObject
  // scans ascending Inv slots (modServer.bas:154-163), never EquippedObject.
  add('TakeObj', ([p, id, amount], c) => {
    authority(c, p);
    const object = objects.get(id),
      items = bag(c);
    if (!object) return 0; // modScript.bas:438: an object outside 1-MaxObjects takes nothing
    // Safety boundary: original negative stack amounts can create possessions.
    if (amount < 0) throw new Error('TakeObj requires a non-negative amount');
    const item = items.filter(i => i.objectId === id && !i.equipped).sort((a, b) => a.slot - b.slot)[0];
    if (!item) return 0;
    const stack = [6, 11].includes(object.type);
    // modScript.bas:445-458: a zero stack amount leaves the stack and returns 0.
    if (stack && amount === 0) return 0;
    if (!Number.isInteger(item.value) || item.value < 0 || item.value > LONG_MAX)
      throw new Error('Invalid inventory value');
    if (stack) {
      if (item.value < 1 || item.quantity !== item.value || item.durability != null)
        throw new Error('Invalid inventory stack value');
      if (item.value < amount) return 0;
      if (item.value > amount) {
        item.value -= amount;
        item.quantity = item.value;
      } else items.splice(items.indexOf(item), 1);
      return amount;
    }
    // Physical objects occupy exactly one original Inv slot; their Value is
    // durability/data, never a quantity. Reject unrepresentable host state.
    if (item.quantity !== 1) throw new Error('Invalid physical inventory quantity');
    items.splice(items.indexOf(item), 1);
    return 1;
  });
  add('SetItemSuffix', ([p, slot, suffix], c) => {
    authority(c, p);
    const item = bag(c).find(i => i.slot === slot && !i.equipped);
    if (!item) return 0;
    const object = objects.get(item.objectId);
    if (![1, 2, 3, 4, 7, 8, 10].includes(object.type)) return 0;
    // VB assignment is to Byte (no wrapping). Nonzero modifiers require the
    // real affix/stat capability; unknown effects must not create invalid saves.
    if (suffix < 0 || suffix > 255) throw new Error('Item suffix Byte overflow');
    if (suffix !== 0 && (!affixes || !affixes.valid({...item, suffix}, object)))
      throw new Error('Unsupported item suffix/modifier context');
    item.suffix = suffix;
    return 0;
  });
  add('GetPlayerMap', ([p], c) => {
    authority(c, p);
    const m = c.session?.state?.mapId ?? c.mapId;
    if (!Number.isInteger(m) || m < 1 || m > 3000) throw new Error('Invalid map context');
    return m;
  });
  add('PlayerMessage', ([p, text, color], c, vm) => {
    authority(c, p);
    if (typeof text !== 'string' || text.length > 4096 || !ansiText(text)) throw new Error('ANSI context');
    if (color < 0) throw new Error('Message bounds');
    if (vm.messages.length < 100) vm.messages.push({player: p, text, color: color % 16});
    return 0;
  });
  // mbsc.inc / FunctionTable119 -> modScript.bas:1183-1186, opcode112.
  // Single-player delivery only; effects are transactional output, never saves.
  add('CreatePlayerFloatText', ([p, text, color], c, vm) => {
    authority(c, p);
    const state = c.session?.state;
    if (
      !state ||
      state.mapId !== c.mapId ||
      !Number.isInteger(c.mapId) ||
      c.mapId < 1 ||
      c.mapId > 3000 ||
      !(maps?.get(c.mapId)
        ? inBounds(maps.get(c.mapId), state.x, state.y)
        : [state.x, state.y].every(v => Number.isInteger(v) && v >= 0 && v <= 11))
    )
      throw new Error('Invalid float text position/map context');
    if (text.length > 4096 || !ansiText(text))
      throw new Error('Float text ANSI context unavailable or text bounds');
    if (color < 0) throw new Error('Float text color bounds');
    // Output caps only limit what is shown (the original had none); the script carries on.
    if (vm.floatTexts.length >= 20) return 0;
    vm.floatTexts.push({mapId: c.mapId, x: state.x, y: state.y, text, color: color % 16});
    return 0;
  });
  add('HasObj', ([p, id], c) => {
    authority(c, p);
    const obj = objects.get(id),
      items = bag(c);
    if (!obj) return 0; // no such object: nobody can hold one
    const relevant = items.filter(i => i.objectId === id),
      stack = [6, 11].includes(obj.type);
    for (const item of relevant) {
      if (!Number.isInteger(item.value) || item.value < 0 || item.value > LONG_MAX)
        throw new Error('Invalid inventory item value');
      if (stack) {
        if (item.equipped || item.value < 1 || item.quantity !== item.value || item.durability != null)
          throw new Error('Invalid inventory stack/equipment context');
      } else if (item.quantity !== 1) throw new Error('Invalid physical inventory quantity');
    }
    // Source: first ascending stack value, versus one count per physical bag
    // and equipment slot (modScript.bas:323-350), never fabricated food stacks.
    if (stack) return relevant.sort((a, b) => a.slot - b.slot)[0]?.value ?? 0;
    return relevant.length;
  });
  for (const [field, suffix] of [
    ['hp', 'HP'],
    ['mana', 'Mana'],
    ['energy', 'Energy'],
  ]) {
    add(`GetPlayer${suffix}`, ([p], c) => {
      authority(c, p);
      return long(c.session?.state?.[field]);
    });
    add(`GetPlayerMax${suffix}`, ([p], c) => {
      authority(c, p);
      return long(c.session?.state?.[`max${suffix[0]}${suffix.slice(1).toLowerCase()}`]);
    });
    // HP's property is maxHp, not maxHP. Default to current hp if maxHp not set.
    if (field === 'hp')
      add('GetPlayerMaxHP', ([p], c) => {
        authority(c, p);
        const s = c.session?.state;
        return long(s?.maxHp ?? s?.maxHP ?? s?.hp ?? 20);
      });
    add(`SetPlayer${suffix}`, ([p, value], c) => {
      authority(c, p);
      if (!c.session?.state || !Number.isInteger(c.session.state[field]))
        throw new Error('Missing vital context');
      c.session.state[field] = Math.min(255, Math.max(field === 'hp' ? 1 : 0, value));
      return 0;
    });
  }
  for (let n = 0; n <= 4; n++)
    add(`RunScript${n}`, ([name, ...args], c, vm) => {
      args.forEach((v, i) => (c.parameters[i] = v));
      return vm.run(name, c.parameters);
    });
  add('Random', ([max], c) => {
    if (max < 1 || !Array.isArray(c.randomValues))
      throw new Error('Deterministic RNG context/positive bound required');
    const index = c.randomIndex ?? 0,
      value = c.randomValues[index];
    if (!Number.isFinite(value) || value < 0 || value >= 1)
      throw new Error('Deterministic RNG exhausted/invalid');
    c.randomIndex = index + 1;
    return Math.floor(value * max);
  });
  // The bare runtime's Timer; the live game uses game/monsters/scripts.mjs TIMER, whose
  // timers run when due (runDueTimers) and at logout (server.mjs leaveGame).
  add('Timer', ([p, seconds, name], c) => {
    authority(c, p);
    if (
      !Number.isSafeInteger(c.now) ||
      c.now < 1 ||
      !Array.isArray(c.runtimeTimers) ||
      c.runtimeTimers.length !== 20
    )
      throw new Error('Timer lifecycle context unavailable');
    const slot = c.runtimeTimers.findIndex(t => t === null);
    if (slot < 0) throw new Error('Timer slots exhausted; original silent loss not accepted');
    c.runtimeTimers[slot] = {due: c.now + Math.max(0, Math.min(86400, seconds)) * 1000, name, player: p};
    return 0;
  });
  registerExpansion(bindings, {
    maps,
    objects,
    affixes,
    characters,
    monsterCatalog,
    bank,
    ground,
    guilds,
    magicName,
  });
  return bindings;
}
export class ScriptRuntime {
  constructor(corpus, registry) {
    this.rows = new Map();
    this.asts = new Map();
    this.registry = new Map(registry);
    if (!Array.isArray(corpus.rows) || corpus.rows.length > 10000) throw new Error('Script library bounds');
    for (const row of corpus.rows) {
      const name = upper(row.name);
      if (this.rows.has(name)) throw new Error('Duplicate script name');
      if (typeof row.source !== 'string' || row.source.length > 65536)
        throw new Error('Source memory bounds');
      this.rows.set(name, row);
    }
    this.natives = new Map(corpus.natives.map(n => [upper(n.name), n]));
    this.constants = new Map(Object.entries(corpus.constants).map(([k, v]) => [upper(k), v]));
  }
  runDueTimers(context, limits = {}) {
    const staged = structuredClone(context),
      results = [];
    if (
      !Number.isSafeInteger(staged.now) ||
      !Array.isArray(staged.runtimeTimers) ||
      staged.runtimeTimers.length !== 20
    )
      throw new Error('Timer lifecycle context unavailable');
    for (let slot = 0; slot < 20; slot++) {
      const timer = staged.runtimeTimers[slot];
      if (timer && timer.due > 0 && staged.now >= timer.due) {
        staged.runtimeTimers[slot] = null;
        staged.parameters[0] = timer.player;
        results.push(this.execute(timer.name, staged, limits));
      }
    }
    commit(context, staged);
    return results;
  }
  execute(name, context, limits = {}) {
    const settings = {instructions: 20000, recursion: 32, memory: 1048576, ...limits};
    for (const [k, v] of Object.entries(settings))
      if (
        !['instructions', 'recursion', 'memory'].includes(k) ||
        !Number.isInteger(v) ||
        v < 1 ||
        v > (k === 'recursion' ? 64 : 1048576)
      )
        throw new Error('Invalid execution budget');
    const original = context;
    // The world's ground items go in by reference, not copied (copying every map's items for every
    // hook was most of a zone crossing's cost): a script that changes a map's items gets that map
    // copied first (MonsterServices.groundFor), so a failed script still leaves the world as it was.
    if (context && Object.hasOwn(context, 'sharedGroundMaps')) {
      const {sharedGroundMaps, players, monsterMaps, session, playerTimers, ...rest} = context;
      const staged = structuredClone({...rest, playerTimers});
      staged.sharedGroundMaps = {...sharedGroundMaps};
      // Monster areas and players: copied as the script reaches them (see lazyTable).
      if (monsterMaps && typeof monsterMaps === 'object')
        staged.monsterMaps = lazyTable(monsterMaps, (_k, v) => structuredClone(v));
      if (session !== undefined) {
        staged.session = copySession(
          session,
          staged.monsterMaps ?? monsterMaps,
          staged.parameters,
          staged.runtimeTimers,
        );
        // (the acting session's timers are the context's runtimeTimers, as they were one object)
        if (staged.session?.combat && rest.runtimeTimers === session?.combat?.runtimeTimers)
          staged.runtimeTimers = staged.session.combat.runtimeTimers;
      }
      if (players && typeof players === 'object')
        staged.players = lazyTable(players, (key, v) =>
          v === session
            ? staged.session
            : copySession(
                v,
                staged.monsterMaps ?? monsterMaps,
                staged.parameters,
                staged.playerTimers?.[key],
              ),
        );
      context = staged;
    } else context = structuredClone(context);
    const messages = [],
      floatTexts = [],
      trace = [],
      scripts = [];
    let instructions = 0,
      depth = 0,
      memory = 0;
    let currentSource = name,
      lastNode;
    const error = (message, node) => {
      throw new ScriptExecutionError(message, node, currentSource);
    };
    const charge = (node, bytes = 0) => {
      if (node) lastNode = node;
      if (++instructions > settings.instructions) error('Instruction budget exceeded', node);
      memory += bytes;
      if (memory > settings.memory) error('Memory budget exceeded', node);
    };
    const vm = {messages, floatTexts, run};
    const numeric = v => long(v);
    // MBSC compile-time constant: a plain numeric value string
    // (Compiler.cpp:1874-1899); literals, CONST tokens and recursively
    // folded constant expressions.
    const constantNode = (constants, n) =>
      n.kind === 'number' ||
      n.kind === 'string' ||
      (n.kind === 'variable' && (constants.has(upper(n.name)) || this.constants.has(upper(n.name)))) ||
      (n.kind === 'unary' && constantNode(constants, n.value)) ||
      (n.kind === 'binary' && constantNode(constants, n.left) && constantNode(constants, n.right));
    // Script-scoped CONST values (program-scope tokens, Compiler.cpp:222-236);
    // first duplicate wins (GetLocalToken first hit, Compiler.cpp:125-154).
    const constantsCache = new Map();
    const constantsFor = ast => {
      let m = constantsCache.get(ast);
      if (!m) {
        m = new Map();
        for (const c of ast.constants) {
          const lit =
            c.value.kind === 'number'
              ? c.value
              : c.value.kind === 'unary' && c.value.op === '-' && c.value.value.kind === 'number'
                ? c.value.value
                : null;
          if (!lit)
            error(
              `CONST value must be a numeric literal (IsNumber: digits and '-' only, Definitions.cpp:878-890)`,
              c.loc,
            );
          const key = upper(c.name);
          if (!m.has(key))
            m.set(
              key,
              literal32(c.value.kind === 'unary' ? -parseInt(lit.value, 10) : parseInt(lit.value, 10)),
            );
        }
        constantsCache.set(ast, m);
      }
      return m;
    };
    // MBSC true is -1 (all ones), false is 0 (Definitions.cpp:171-183).
    const cmp = (op, x, y) =>
      op === '='
        ? x === y
        : op === '<>'
          ? x !== y
          : op === '<'
            ? x < y
            : op === '>'
              ? x > y
              : op === '<='
                ? x <= y
                : x >= y;
    const runtime = this;
    function procedure(ast, proc, args) {
      charge(proc, 64 + proc.params.length * 16);
      if (++depth > settings.recursion) error('Recursion budget exceeded', proc);
      const vars = new Map(),
        types = new Map();
      const declare = (name, type, value) => {
        charge(proc, 64 + name.length * 2);
        const key = upper(name);
        if (types.has(key)) error(`Duplicate local ${name}`, proc);
        types.set(key, type);
        vars.set(key, value);
      };
      // A STRING parameter fed an empty (0) Parameter slot is a NULL BSTR, i.e. "".
      // Main's parameters come from the shared Parameter() table, whose slots beyond the
      // ones a hook passes keep the previous script's values (a JOINZONE script declared
      // like a ZONESAY one reads a stale player number as its message). A stale value of
      // the other type reads as that type's empty value instead of failing the hook.
      const isMain = upper(proc.name ?? '') === 'MAIN';
      proc.params.forEach((p, i) => {
        let v = args[i];
        if (p.type === 'STRING' && (v === 0 || (isMain && typeof v === 'number'))) v = '';
        else if (isMain && p.type === 'LONG' && typeof v === 'string') v = 0;
        declare(p.name, p.type, typed(v, p.type));
      });
      // MBSC zero-initializes locals at entry (Token.cpp:358-377): LONG loads
      // 0; STRING holds a NULL BSTR pointer that native boundaries marshal as
      // "" (modScript.bas:96-105).
      if (proc.kind === 'FUNCTION') declare(proc.name, proc.result, proc.result === 'LONG' ? 0 : '');
      const collect = body => {
        for (const s of body) {
          if (s.kind === 'dim')
            for (const d of s.declarations) declare(d.name, d.type, d.type === 'LONG' ? 0 : '');
          if (s.yes) collect(s.yes);
          if (s.no) collect(s.no);
          if (s.body) collect(s.body);
          if (s.preamble) collect(s.preamble);
          if (s.cases) s.cases.forEach(c => collect(c.body));
        }
      };
      collect(proc.body);
      const scriptConstants = constantsFor(ast);
      const isConstant = n => constantNode(scriptConstants, n);
      const assign = (name, value, node) => {
        const key = upper(name);
        if (!types.has(key)) error(`Undeclared variable ${name}`, node);
        vars.set(key, typed(value, types.get(key)));
      };
      function value(node) {
        charge(node);
        switch (node.kind) {
          case 'number':
            return literal32(node.value);
          case 'string':
            charge(node, node.value.length * 2);
            return node.value;
          case 'variable': {
            const key = upper(node.name);
            if (vars.has(key)) {
              const v = vars.get(key);
              if (v === undefined) error(`Uninitialized variable ${node.name}; semantics unverified`, node);
              return v;
            }
            if (scriptConstants.has(key)) return scriptConstants.get(key);
            if (runtime.constants.has(key)) return runtime.constants.get(key);
            if (runtime.natives.get(key)?.params.length === 0)
              return value({kind: 'call', name: node.name, args: [], loc: node.loc});
            error(`Unknown identifier ${node.name}`, node);
            break;
          }
          case 'unary': {
            if (node.op === '-') {
              if (node.value.kind === 'number') return literal32(-parseInt(node.value.value, 10));
              return wrap32(-numeric(value(node.value)));
            }
            // NOT/! => NOT EAX (Definitions.cpp:287-295); C fold -Val1-1 (297-305).
            return wrap32(~numeric(value(node.value)));
          }
          case 'binary': {
            // MBSC evaluates the right operand first (Compiler.cpp:1845-1930).
            const right = value(node.right),
              left = value(node.left);
            switch (node.op) {
              case '&':
                return wrap32(left & right); // AND EAX (Definitions.cpp:15-25)
              case '|':
                return wrap32(left | right); // OR EAX
              case '$':
                return wrap32(left ^ right); // XOR EAX (Definitions.cpp:1933)
              case '=':
              case '<>':
              case '<':
              case '>':
              case '<=':
              case '>=':
                if (typeof left !== typeof right)
                  error(
                    `Cannot convert type '${typeof left === 'string' ? 'STRING' : 'LONG'}' to type '${typeof right === 'string' ? 'STRING' : 'LONG'}' in ${node.op} (identical operand types required, Compiler.cpp:1869)`,
                    node,
                  );
                if (typeof left === 'string') {
                  // Only = and <> have STRING implementations (STRCMP,
                  // Definitions.cpp:56-87); ordering comparisons are LONG-only.
                  if (node.op === '<' || node.op === '>' || node.op === '<=' || node.op === '>=')
                    error(
                      `No ${node.op} operator for STRING: only = and <> have string implementations (Definitions.cpp:1938-1996)`,
                      node,
                    );
                  // STRCMP -> server StrCmp: UCase$ equality (modScript.bas:621-623).
                  const eq = left.toUpperCase() === right.toUpperCase();
                  return (node.op === '=' ? eq : !eq) ? -1 : 0;
                }
                return cmp(node.op, left, right) ? -1 : 0;
              case '+':
                if (typeof left === 'string' && typeof right === 'string') return left + right; // STRCAT (modScript.bas:616-618)
                if (typeof left === 'string' || typeof right === 'string')
                  error(
                    `Cannot convert type '${typeof left === 'string' ? 'STRING' : 'LONG'}' to type '${typeof right === 'string' ? 'STRING' : 'LONG'}' in + (identical operand types required, Compiler.cpp:1869)`,
                    node,
                  );
                return wrap32(left + right);
              case '-':
                return wrap32(left - right);
              case '*':
                return mul32(left, right);
              case '/': {
                const x = long(left),
                  y = long(right);
                if (y === 0)
                  error('Divide by zero (IDIV #DE fault / eDIVIDEBYZERO, Definitions.cpp:211-243)', node);
                if (x === LONG_MIN && y === -1)
                  error(
                    'Signed division overflow (INT_MIN / -1 is an IDIV #DE fault, Definitions.cpp:211-243)',
                    node,
                  );
                return wrap32(Math.trunc(x / y));
              }
              case '%': {
                const x = long(left),
                  y = long(right);
                if (y === 0)
                  error('Divide by zero (IDIV #DE fault / eDIVIDEBYZERO, Definitions.cpp:262-283)', node);
                if (isConstant(node.left) && isConstant(node.right)) {
                  const r = x % y;
                  return r === 0 ? 0 : r;
                } // C fold: dividend-sign (Val1%Val2, Definitions.cpp:256-260); normalize -0
                // Runtime codegen: XOR EDX,EDX;IDIV;MOV EAX,EDX — the remainder
                // is 0..|y|-1 (unsigned dividend, signed divisor).
                const D = x >>> 0,
                  q = Math.trunc(D / y);
                if (q > LONG_MAX || q < LONG_MIN)
                  error(
                    'Modulus IDIV overflow: quotient out of 32-bit range (#DE fault, Definitions.cpp:262-283)',
                    node,
                  );
                return D - q * y;
              }
              case '^': {
                if (!isConstant(node.left) || !isConstant(node.right))
                  error(
                    'Non-constant exponent operator not yet available (MBSC folds constant ^ constant only, Definitions.cpp:245-260)',
                    node,
                  );
                const p = Math.pow(left, right),
                  t = Math.trunc(p);
                // (int) double cast: out-of-range/NaN is the x86 FIST indefinite value.
                return !Number.isFinite(p) || t > LONG_MAX || t < LONG_MIN ? LONG_MIN : t;
              }
              default:
                return error(`Operator '${node.op}' has no MBSC codegen; parse-only`, node); // (throws)
            }
          }
          case 'call': {
            const key = upper(node.name),
              native = runtime.natives.get(key);
            const local = ast.procedures.find(p => upper(p.name) === key);
            if (local) {
              if (node.args.length !== local.params.length) error(`Arity mismatch ${node.name}`, node);
              // Call arguments evaluate right-to-left (Compiler.cpp:2487).
              const callArgs = new Array(node.args.length);
              for (let i = node.args.length - 1; i >= 0; i--) callArgs[i] = value(node.args[i]);
              return procedure(ast, local, callArgs);
            }
            if (!native) error(`Unknown function ${node.name}`, node);
            // Compiler.cpp:2470-2494 checks exact declared count and types;
            // no native-specific extra-argument or type-check bypass exists.
            if (node.args.length !== native.params.length)
              error(`Native arity mismatch ${native.name}`, node);
            const callArgs = new Array(node.args.length);
            for (let i = node.args.length - 1; i >= 0; i--) callArgs[i] = value(node.args[i]);
            for (let i = 0; i < callArgs.length; i++) typed(callArgs[i], native.params[i].type);
            const fn = runtime.registry.get(key);
            if (!fn) error(`Unsupported native ${native.name}`, node);
            trace.push({name: native.name, args: structuredClone(callArgs)});
            charge(node, 32 + JSON.stringify(callArgs).length * 2);
            // Player-first natives act on the named player's record. In the live
            // world that player may be anyone on the roster, not only the caller.
            let callContext = context;
            const target = PLAYER_FIRST.has(upper(native.params[0]?.name ?? '')) ? callArgs[0] : null;
            // Live world: an unoccupied player slot (1–80) is a zeroed VB record in the
            // original server, so roster loops (For i = 1 To GetMaxUsers()) read 0/""
            // and their writes vanish instead of failing the whole script.
            if (
              context.playerTimers &&
              Number.isInteger(target) &&
              target >= 1 &&
              target <= 80 &&
              target !== context.playerId &&
              !context.players?.[target] &&
              !context.inactivePlayers?.[target]
            )
              return native.result === 'VOID' ? 0 : typed(native.result === 'STRING' ? '' : 0, native.result);
            if (
              !fn.routesPlayers &&
              Number.isInteger(target) &&
              target !== context.playerId &&
              context.players?.[target]
            ) {
              const session = context.players[target];
              callContext = {
                ...context,
                playerId: target,
                session,
                mapId: session.state.mapId,
                runtimeTimers: context.playerTimers?.[target] ?? context.runtimeTimers,
              };
            }
            const result = fn(callArgs, callContext, vm);
            if (callContext !== context)
              for (const k of ['projectileRequests', 'visualEffects', 'floatTexts', 'monsterAttacks'])
                if (callContext[k] !== undefined && callContext[k] !== context[k])
                  context[k] = callContext[k];
            return native.result === 'VOID' ? 0 : typed(result, native.result);
          }
          default:
            error(`Unsupported expression ${node.kind}`, node);
        }
      }
      // ---- Flat-PC program. MBSC GOTO/labels are plain function-local byte
      // jumps (Definitions.cpp:1787-1819) with no block unwinding. EXIT FOR /
      // EXIT WHILE bind at compile time to the innermost enclosing loop's exit
      // label (code-stack top, Definitions.cpp:994-996,1143-1147), so the
      // binding is resolved statically at emit time — never at runtime. ----
      const ir = [],
        labels = new Map(),
        loopStack = [],
        push = it => {
          ir.push(it);
          return ir.length - 1;
        };
      const emitStmt = s => {
        if (s.kind === 'if') {
          const c = push({kind: 'cond', s});
          const yes = ir.length;
          for (const n of s.yes) emitStmt(n);
          // The taken branch must skip the other one: IfCondition emits a jump
          // out of the executed branch (Definitions.cpp:285-314).
          const j = push({kind: 'jump', to: null});
          const no = ir.length;
          for (const n of s.no) emitStmt(n);
          ir[c].yes = yes;
          ir[c].no = no;
          ir[j].to = ir.length;
        } else if (s.kind === 'for') {
          // Layout: [forInit][forHead][body...][forNext][exit:] — the counter
          // is assigned once at FOR entry (Definitions.cpp:1001-1042); the only
          // exit test is at NEXT: re-eval END, INC counter, CMP, JG
          // (Definitions.cpp:1101-1120). No pre-check: the body always runs at
          // least once.
          const init = push({kind: 'forInit', s});
          const head = push({kind: 'forHead', s});
          loopStack.push({kind: 'FOR', exitIndex: null});
          for (const n of s.body) emitStmt(n);
          const next = push({kind: 'forNext', s});
          const exit = ir.length;
          loopStack[loopStack.length - 1].exitIndex = exit;
          loopStack.pop();
          ir[init].headIndex = head;
          ir[init].exitIndex = exit;
          ir[head].exitIndex = exit;
          ir[next].headIndex = head;
          ir[next].exitIndex = exit;
        } else if (s.kind === 'while') {
          const frame = push({kind: 'whileInit', s});
          const head = push({kind: 'whileHead', s});
          loopStack.push({kind: 'WHILE', exitIndex: null});
          for (const n of s.body) emitStmt(n);
          const tail = push({kind: 'whileTail', s});
          const exit = ir.length;
          loopStack[loopStack.length - 1].exitIndex = exit;
          loopStack.pop();
          ir[frame].headIndex = head;
          ir[head].exitIndex = exit;
          ir[tail].headIndex = head;
        } else if (s.kind === 'select') {
          const c = push({kind: 'select', s});
          const starts = [],
            jumps = [];
          // Each case body is followed by a jump to the END SELECT label
          // (CaseStatement emits LEA/JMP endselect before the next case,
          // Definitions.cpp:1439-1450).
          for (const cs of s.cases) {
            starts.push(ir.length);
            for (const n of cs.body) emitStmt(n);
            jumps.push(push({kind: 'jump', to: null}));
          }
          const end = ir.length; // endselect label (Definitions.cpp:1511-1520)
          ir[c].caseStarts = starts;
          ir[c].end = end;
          for (const j of jumps) ir[j].to = end;
        } else {
          const e = push(s);
          if (s.kind === 'label') {
            const k = upper(s.name);
            if (!labels.has(k)) labels.set(k, ir.length);
          }
          if (s.kind === 'exit') {
            // Static innermost-loop binding, like the compiler's code stack.
            let i = loopStack.length - 1;
            while (i >= 0 && loopStack[i].kind !== s.target) i--;
            if (i >= 0) e.loopRef = loopStack[i];
          }
        }
      };
      for (const s of proc.body) emitStmt(s);
      for (const e of ir) if (e.loopRef) e.exitIndex = e.loopRef.exitIndex;
      const finish = () => {
        depth--;
        if (proc.kind === 'SUB') return 0;
        const result = vars.get(upper(proc.name));
        if (result === undefined) error('Uninitialized function return; semantics unverified', proc);
        return result;
      };
      let pc = 0;
      while (pc < ir.length) {
        const it = ir[pc++];
        switch (it.kind) {
          case 'label':
          case 'dim':
            break;
          case 'assign': {
            charge(it);
            assign(it.name, value(it.value), it);
            break;
          }
          case 'callStatement': {
            charge(it);
            value(it.value);
            break;
          }
          case 'cond': {
            charge(it);
            pc = numeric(value(it.s.condition)) !== 0 ? it.yes : it.no;
            break;
          }
          case 'jump': {
            charge(it);
            pc = it.to;
            break;
          }
          case 'forInit': {
            charge(it);
            assign(it.s.name, numeric(value(it.s.from)), it);
            pc = it.headIndex;
            break;
          }
          case 'forHead': {
            charge(it);
            break;
          }
          case 'forNext': {
            charge(it);
            // END expression re-evaluated before the +1 (Definitions.cpp:1101-1117).
            const endVal = numeric(value(it.s.to));
            let c = numeric(vars.get(upper(it.s.name))) + 1;
            if (c > LONG_MAX) c = LONG_MIN; // INC DWORD wraps
            vars.set(upper(it.s.name), c);
            pc = c > endVal ? it.exitIndex : it.headIndex;
            break;
          }
          case 'whileInit': {
            charge(it);
            break;
          }
          case 'whileHead': {
            charge(it);
            if (numeric(value(it.s.condition)) === 0) pc = it.exitIndex;
            break;
          }
          case 'whileTail': {
            pc = it.headIndex;
            break;
          }
          case 'goto': {
            charge(it);
            const target = labels.get(upper(it.target));
            if (target === undefined)
              error(`GOTO label ${it.target} not found (eINVALIDLABEL, Definitions.cpp:1787-1819)`, it);
            pc = target;
            break;
          }
          case 'exit': {
            charge(it);
            if (it.target === 'FUNCTION' || it.target === 'SUB') return finish();
            if (it.exitIndex === undefined)
              error(
                `Exit ${it.target} has no enclosing ${it.target} loop in source (code-stack top empty, Definitions.cpp:1143-1147)`,
                it,
              );
            pc = it.exitIndex;
            break;
          }
          case 'select': {
            charge(it);
            let v = value(it.s.value);
            // MBSC leaves the selector in EAX (Definitions.cpp:1399-1509).
            // Ordinary pre-CASE LONG assignments execute in place; a
            // call/variable RHS loads EAX and clobbers the selector, a
            // constant RHS writes memory directly.
            for (const p of it.s.preamble ?? []) {
              charge(p);
              if (p.kind === 'dim') continue;
              if (p.kind !== 'assign' || types.get(upper(p.name)) !== 'LONG' || typeof v !== 'number')
                error('SELECT preamble register effects unsupported for this statement/type', p);
              const result = numeric(value(p.value));
              assign(p.name, result, p);
              if (!isConstant(p.value)) v = result;
            }
            const idx = it.s.cases.findIndex(cs => cs.values === null || cs.values.some(n => value(n) === v));
            // A non-matching SELECT jumps to the END SELECT label: nothing
            // executes (Definitions.cpp:1511-1520).
            pc = idx >= 0 ? it.caseStarts[idx] : it.end;
            break;
          }
          default:
            error(`Unverified statement ${it.kind}`, it);
        }
      }
      return finish();
    }
    function run(scriptName, parameters) {
      if (typeof scriptName !== 'string') error('Invalid script name');
      // modScript.bas RunScript: a name with no script (empty, too long) runs nothing and returns 0.
      // eslint-disable-next-line no-control-regex -- script names may not hold control characters
      if (scriptName.length < 1 || scriptName.length > 25 || /[\x00-\x1f]/.test(scriptName)) return 0;
      const row = runtime.rows.get(upper(scriptName));
      if (!row) return 0;
      const previous = currentSource;
      currentSource = row.name;
      scripts.push(row.name);
      charge(null, 64 + row.source.length * 2);
      let ast = runtime.asts.get(upper(scriptName));
      if (!ast) {
        ast = parse(row.source, row.name);
        runtime.asts.set(upper(scriptName), ast);
      }
      const main = ast.procedures.find(p => upper(p.name) === 'MAIN');
      if (!main) error('Main entry point missing');
      const result = procedure(ast, main, parameters);
      currentSource = previous;
      return result;
    }
    try {
      if (
        !Number.isInteger(context.playerId) ||
        context.playerId < 1 ||
        context.playerId > 80 ||
        (context.playerId !== 1 && context.players?.[context.playerId] !== context.session)
      )
        error('Player authority unavailable');
      if (!Array.isArray(context.parameters) || context.parameters.length !== 6)
        error('Six shared Parameter slots required');
      // Hooks such as MAPSAY/BROADCAST receive Parameter(1) as a BSTR (modProcess.bas Case 6/15).
      context.parameters.forEach(v =>
        typeof v === 'string'
          ? // eslint-disable-next-line no-control-regex -- ASCII, NUL included
            (v.length <= 1024 && !/[^\x00-\x7f]/.test(v)) || error('Invalid string parameter')
          : long(v),
      );
      const result = run(name, context.parameters);
      commit(original, context);
      return {value: result, messages, floatTexts, trace, scripts, instructions, memory};
    } catch (e) {
      if (e instanceof ScriptDiagnostic) throw e;
      error(e.message, lastNode);
    }
  }
}
