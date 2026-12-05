// Original skills (fishing, mining, lumberjacking; cooking/enchanting/smithing
// are staff-only placeholders). The original split one action across client
// and server; the web server owns all of it:
//  - DirectXClient/modSkills.bas UseSkill: not dead, 500 ms between uses (the
//    timer restarts on every attempt), facing a water/ore/tree tile (attribute
//    13/14/16), at least 5 energy.
//  - Server/modSkills.bas ProcessSkillData: costs 5 energy; success when
//    Int(Rnd*100)+1 <= 20+Level/5; a success gives 1 skill experience (level up
//    at Int(5*Level^1.3)), rolls the reward, runs CATCHFISH/MINEORE/CHOPLUMBER
//    with Parameter(1)=reward, then GiveObj; the map sees the player's swing and
//    a "Caught/Mined/Chopped" float text. Other skills run SKILL<n>.
//  - DirectXClient/modSkills.bas ProcessUsedSkill/ProcessSkillLevelUp: chat lines.
// Reward objects are the original World settings (data/source/tables/Data.csv
// columns ObjSmallFish..ObjHighOre, data/source/schema.sql), asserted by tests.
import {giveObject} from '../items/inventory.mjs';

export const MAX_SKILL = 10;
export const MAX_MAGIC = 255;
export const SKILL_OBJECTS = Object.freeze({
  smallFish: 153,
  mediumFish: 152,
  largeFish: 148,
  lumber: 215,
  lowOre: 216,
  medOre: 217,
  highOre: 218,
});
export const SKILLS = Object.freeze({
  1: Object.freeze({
    name: 'Fishing',
    noun: 'fishing',
    tile: 13,
    verb: 'fish',
    script: 'CATCHFISH',
    float: 'Caught',
    description: 'Catch Fish or whatever else may be lurking in the water.',
  }),
  2: Object.freeze({
    name: 'Mining',
    noun: 'mining',
    tile: 14,
    verb: 'mine',
    script: 'MINEORE',
    float: 'Mined',
    description: 'Dig beneath the earth to find Ore for blacksmithing.',
  }),
  3: Object.freeze({
    name: 'Lumberjacking',
    noun: 'lumberjacking',
    tile: 16,
    verb: 'chop',
    script: 'CHOPLUMBER',
    description: 'Chop trees to get lumber.',
  }),
  4: Object.freeze({name: 'Cooking', noun: 'cooking', staff: true, description: 'Cook stuff'}),
  5: Object.freeze({name: 'Enchanting', noun: 'enchanting', staff: true, description: 'Enchant stuff'}),
  6: Object.freeze({name: 'Smithing', noun: 'smithing', staff: true, description: 'Smith stuff'}),
});
const DIRECTIONS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];
const LONG_MAX = 2147483647;
const YELLOW = 14,
  WHITE = 15,
  LIGHT_RED = 12,
  LIGHT_CYAN = 11;
const validSkill = n => Number.isInteger(n) && n >= 1 && n <= MAX_SKILL;
const validMagicNumber = n => Number.isInteger(n) && n >= 1 && n <= MAX_MAGIC;

// Experience needed for the next level (VB Int(5 * Level ^ 1.3)).
export const nextSkillLevel = level => Math.floor(5 * level ** 1.3);
// Skills and magic share the original SkillData record (Level 0-255, Experience
// Long). Saved as session.skills (1-10) and session.magic (spell 1-255):
// {"<n>": {level, experience}}. modServer.bas saves negative experience as 0.
function book(field, valid) {
  const write = (session, n, record) => {
    (session[field] ??= {})[n] = record;
  };
  return {
    valid: records =>
      records === undefined ||
      (!!records &&
        typeof records === 'object' &&
        !Array.isArray(records) &&
        Object.entries(records).every(
          ([k, r]) =>
            valid(Number(k)) &&
            String(Number(k)) === k &&
            r &&
            typeof r === 'object' &&
            Number.isInteger(r.level) &&
            r.level >= 0 &&
            r.level <= 255 &&
            Number.isInteger(r.experience) &&
            r.experience >= 0 &&
            r.experience <= LONG_MAX &&
            Object.keys(r).length === 2,
        )),
    read: (session, n) => {
      if (!valid(n)) return null;
      const r = session?.[field]?.[n];
      return {level: r?.level ?? 0, experience: r?.experience ?? 0};
    },
    // modScript.bas Set*Level: level 0-255, experience reset. True when set.
    set(session, n, level) {
      if (!valid(n) || !Number.isInteger(level) || level < 0 || level > 255) return false;
      write(session, n, {level, experience: 0});
      return true;
    },
    // modScript.bas Give*Exp: below level 255, add; reaching Int(5*Level^1.3)
    // raises the level and resets experience. Returns the new level on a level up.
    give(session, n, amount) {
      const r = this.read(session, n);
      if (!r || r.level >= 255 || !Number.isInteger(amount)) return null;
      r.experience = Math.max(0, Math.min(LONG_MAX, r.experience + amount));
      if (r.experience >= nextSkillLevel(r.level)) {
        r.level++;
        r.experience = 0;
        write(session, n, r);
        return r.level;
      }
      write(session, n, r);
      return null;
    },
  };
}
const skills = book('skills', validSkill),
  magic = book('magic', validMagicNumber);
// DirectXClient/modSkills.bas ProcessSkillLevelUp (skills 1-6) and ProcessMagicLevelUp lines.
const skillLine = (n, level) =>
  SKILLS[n]
    ? {text: `Your ${SKILLS[n].noun} skill has increased to level ${level}!`, color: LIGHT_RED}
    : null;
const magicLine = (name, level) => ({
  text: `Your ${name} has increased to level ${level}!`,
  color: LIGHT_RED,
});

export const validSkills = skills.valid,
  readSkill = skills.read;
export function setSkillLevel(session, n, level) {
  return skills.set(session, n, level) ? skillLine(n, level) : null;
}
export function giveSkillExp(session, n, amount) {
  const level = skills.give(session, n, amount);
  return level === null ? null : skillLine(n, level);
}
export const validMagic = magic.valid,
  readMagic = magic.read;
// name: the spell's name as the client knows it ('' for an undefined spell).
export function setMagicLevel(session, n, level, name = '') {
  return magic.set(session, n, level) ? magicLine(name, level) : null;
}
export function giveMagicExp(session, n, amount, name = '') {
  const level = magic.give(session, n, amount);
  return level === null ? null : magicLine(name, level);
}

export class Skills {
  // world: tile lookup; objects: catalog Map; rng: [0,1) draws; now: ms clock;
  // options: the live World options (reward objects ObjSmallFish…ObjHighOre).
  constructor({world, objects, rng = Math.random, now = Date.now, options = null}) {
    Object.assign(this, {world, objects, rng, now, options});
    this.readyAt = new WeakMap();
  }
  rewards() {
    const o = this.options;
    if (!o) return SKILL_OBJECTS;
    return {
      smallFish: o.ObjSmallFish,
      mediumFish: o.ObjMediumFish,
      largeFish: o.ObjLargeFish,
      lumber: o.ObjLumber,
      lowOre: o.ObjLowOre,
      medOre: o.ObjMedOre,
      highOre: o.ObjHighOre,
    };
  }
  // Skills panel (DrawSkillsList listed 4-6 for staff only): cooking, enchanting and smithing
  // do nothing (no SKILL4-6 scripts), so they are not listed at all for now.
  describe(session) {
    return Object.entries(SKILLS)
      .filter(([, s]) => !s.staff)
      .map(([id, s]) => {
        const {level, experience} = readSkill(session, Number(id));
        return {
          id: Number(id),
          name: s.name,
          level,
          experience,
          next: nextSkillLevel(level),
          description: s.description,
        };
      });
  }
  facing(session) {
    const {mapId, x, y, direction} = session.state,
      [dx, dy] = DIRECTIONS[direction] ?? [0, 0];
    return this.world.tile(mapId, x + dx, y + dy);
  }
  // runHook(name, params) runs an original script for this player and returns
  // its output (runLiveHook). Returns an action result for the event stream.
  use(session, n, {runHook}) {
    const notices = [],
      blocked = text => ({
        ok: false,
        event: 'blocked',
        message: '',
        notices: text ? [{text, color: YELLOW}] : [],
      });
    if (!validSkill(n)) return blocked('');
    const state = session.state,
      skill = SKILLS[n],
      now = this.now();
    if (state.hp <= 0 || session.death) return blocked('');
    // The use timer is transient, like the original's LastSkillUse (not saved).
    if (now <= (this.readyAt.get(session) ?? 0)) return blocked('You are too tired!');
    this.readyAt.set(session, now + 500);
    if (skill?.tile) {
      if (this.facing(session)?.att !== skill.tile) return blocked(`You cannot ${skill.verb} here!`);
      if ((state.energy ?? 0) < 5) return blocked(`You are too tired to ${skill.verb}!`);
    }
    state.energy = Math.max(0, (state.energy ?? 0) - 5);
    if (!skill?.tile) {
      const r = runHook(`SKILL${n}`, []);
      return {ok: true, event: 'skill', skillId: n, message: '', hook: r};
    }
    // GoFish / Mining / Lumberjacking.
    const {level} = readSkill(session, n);
    const success = Math.round(20 + level / 5) >= Math.floor(this.rng() * 100) + 1;
    let reward = 0,
      amount = 1,
      objectId = 0;
    if (success) {
      const up = giveSkillExp(session, n, 1);
      if (up) notices.push(up);
      const c = Math.floor(this.rng() * 10) + 1;
      const R = this.rewards();
      if (n === 3) {
        reward = c === 1 ? 5 : c <= 4 ? 3 : 1;
        amount = reward;
        objectId = R.lumber;
      } else {
        const [high, mid, low] =
          n === 1 ? [R.largeFish, R.mediumFish, R.smallFish] : [R.highOre, R.medOre, R.lowOre];
        reward = c === 1 ? high : c <= 4 ? mid : low;
        objectId = reward;
      }
    }
    // A fish/ore option of 0 means nothing was found (GoFish/Mining return 0).
    if (!success || (n !== 3 && !objectId)) {
      const text = {
        1: 'You cast your line into the water, but do not catch anything.',
        2: 'You hack away with your pick, but discover nothing.',
        3: "You chop at the tree's trunk but end up with nothing but splinters.",
      }[n];
      return {
        ok: true,
        event: 'skill',
        skillId: n,
        message: '',
        notices: [...notices, {text, color: YELLOW}],
      };
    }
    // The script runs first (its lines come before the catch line); its return value is ignored.
    const hook = runHook(skill.script, [reward]);
    if (objectId > 0) giveObject(session.inventory.items, objectId, this.objects.get(objectId), amount); // GiveObj ignores object 0
    const name = this.objects.get(objectId)?.name ?? '',
      at = session.state; // after any warp by the script
    const floatText = n === 3 ? `Chopped ${reward} lumber!` : `${skill.float} ${name}`;
    const line =
      n === 1 ? `You caught a ${name}!` : n === 2 ? `You found some ${name}!` : `You chop ${reward} lumber!`;
    return {
      ok: true,
      event: 'skill',
      skillId: n,
      message: '',
      actorEvent: 'player-skill',
      hook,
      notices,
      after: [{text: line, color: WHITE}],
      floatTexts: [{mapId: at.mapId, x: at.x, y: at.y, color: LIGHT_CYAN, text: floatText}],
    };
  }
}
