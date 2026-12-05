// Original skills: DirectXClient/modSkills.bas UseSkill + Server/modSkills.bas
// ProcessSkillData, and the skill natives (modScript.bas).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {
  Skills,
  SKILL_OBJECTS,
  nextSkillLevel,
  validSkills,
  readSkill,
  giveSkillExp,
  setSkillLevel,
  validMagic,
  readMagic,
  giveMagicExp,
  setMagicLevel,
} from '../../game/players/skills.mjs';
import {start, player, settle, until, at} from '../helpers/live-world.mjs';

const ROOT = new URL('../../', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('data/game/catalog.json', ROOT), 'utf8'));
const objects = new Map(catalog.objects.map(o => [o.id, o]));

function csvRow(line) {
  const out = [];
  let field = '',
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(field);
      field = '';
    } else field += ch;
  }
  out.push(field);
  return out;
}

test('skill rewards are the original World settings (Data.csv via schema.sql)', () => {
  const schema = readFileSync(new URL('data/source/schema.sql', ROOT), 'utf8');
  const table = schema.slice(schema.indexOf('CREATE TABLE [Data]'));
  const columns = [...table.slice(0, table.indexOf(');')).matchAll(/^\s*\[(\w+)\]/gm)].map(m => m[1]);
  const row = csvRow(readFileSync(new URL('data/source/tables/Data.csv', ROOT), 'latin1').split(/\r?\n/)[0]);
  const world = Object.fromEntries(columns.map((c, i) => [c, row[i]]));
  assert.deepEqual(SKILL_OBJECTS, {
    smallFish: +world.ObjSmallFish,
    mediumFish: +world.ObjMediumFish,
    largeFish: +world.ObjLargeFish,
    lumber: +world.ObjLumber,
    lowOre: +world.ObjLowOre,
    medOre: +world.ObjMedOre,
    highOre: +world.ObjHighOre,
  });
  for (const id of Object.values(SKILL_OBJECTS))
    assert.equal(objects.get(id)?.type, 6, `object ${id} stacks`);
});

function setup({att = 13, energy = 20, level = 0, access = 0} = {}) {
  let now = 1000;
  const draws = [];
  const tiles = new Map([['1,4', {x: 1, y: 4, att}]]);
  const world = {tile: (mapId, x, y) => (mapId === 7 ? tiles.get(`${x},${y}`) : undefined)};
  const skills = new Skills({
    world,
    objects,
    rng: () => {
      assert.ok(draws.length, 'unexpected draw');
      return draws.shift();
    },
    now: () => now,
  });
  const session = {
    access,
    state: {...at(7, 1, 5), direction: 0, hp: 10, energy},
    inventory: {capacity: 20, items: []},
    ...(level
      ? {skills: {1: {level, experience: 0}, 2: {level, experience: 0}, 3: {level, experience: 0}}}
      : {}),
  };
  const hooks = [],
    runHook = (name, params) => {
      hooks.push([name, params]);
      return {present: true, value: 0, notices: [{text: `${name} ran`, color: 10}]};
    };
  return {
    skills,
    session,
    hooks,
    use: n => skills.use(session, n, {runHook}),
    draw: (...v) => draws.push(...v),
    tick: ms => {
      now += ms;
    },
    draws,
  };
}
const lines = r => (r.notices ?? []).map(n => n.text);

test('UseSkill checks: facing tile, energy, the 500 ms timer and death', () => {
  let s = setup({att: 0});
  assert.deepEqual(lines(s.use(1)), ['You cannot fish here!']);
  assert.equal(s.session.state.energy, 20, 'no energy spent');
  s.tick(501);
  s.session.state.direction = 1;
  assert.deepEqual(lines(s.use(1)), ['You cannot fish here!'], 'facing away from the water');
  s = setup({att: 14, energy: 4});
  assert.deepEqual(lines(s.use(2)), ['You are too tired to mine!']);
  s = setup({att: 16});
  s.draw(0.99);
  assert.equal(s.use(3).ok, true);
  assert.deepEqual(lines(s.use(3)), ['You are too tired!'], 'within 500 ms');
  s.tick(400);
  assert.deepEqual(lines(s.use(3)), ['You are too tired!'], 'every attempt restarts the timer');
  s.tick(501);
  s.draw(0.99);
  assert.equal(s.use(3).ok, true);
  s = setup();
  s.session.state.hp = 0;
  assert.deepEqual(s.use(1), {ok: false, event: 'blocked', message: '', notices: []});
});

test('a failed attempt costs 5 energy and gives nothing', () => {
  const s = setup({att: 13});
  s.draw(0.2); // Int(0.2*100)+1 = 21 > 20
  const r = s.use(1);
  assert.deepEqual(lines(r), ['You cast your line into the water, but do not catch anything.']);
  assert.equal(s.session.state.energy, 15);
  assert.deepEqual(s.session.inventory.items, []);
  assert.deepEqual(s.hooks, []);
  assert.equal(r.actorEvent, undefined);
  assert.equal(readSkill(s.session, 1).experience, 0);
});

test('success: experience, reward roll, the original script with Parameter(1), GiveObj and the map float text', () => {
  const s = setup({att: 13});
  s.draw(0.19, 0); // roll 20 <= 20; C=1 -> large fish
  const r = s.use(1);
  assert.deepEqual(
    lines(r),
    ['Your fishing skill has increased to level 1!'],
    'level 0 levels up on the first catch',
  );
  assert.deepEqual(s.hooks, [['CATCHFISH', [SKILL_OBJECTS.largeFish]]]);
  assert.deepEqual(r.after, [{text: 'You caught a Big Fish!', color: 15}]);
  assert.deepEqual(r.floatTexts, [{...at(7, 1, 5), color: 11, text: 'Caught Big Fish'}]);
  assert.equal(r.actorEvent, 'player-skill');
  assert.deepEqual(
    s.session.inventory.items.map(i => [i.objectId, i.value]),
    [[148, 1]],
  );
  assert.deepEqual(readSkill(s.session, 1), {level: 1, experience: 0});
  assert.equal(s.session.state.energy, 15);
  // Reward bands: C=2..4 medium (30%), 5..10 small (60%).
  s.tick(501);
  s.draw(0, 0.3);
  s.use(1);
  s.tick(501);
  s.draw(0, 0.4);
  s.use(1);
  assert.deepEqual(
    s.session.inventory.items.map(i => [i.objectId, i.value]),
    [
      [148, 1],
      [152, 1],
      [153, 1],
    ],
  );
  assert.deepEqual(readSkill(s.session, 1), {level: 1, experience: 2});
});

test('mining and lumberjacking rewards; lumber stacks by amount', () => {
  let s = setup({att: 14});
  s.draw(0, 0.5);
  let r = s.use(2);
  assert.deepEqual(s.hooks, [['MINEORE', [SKILL_OBJECTS.lowOre]]]);
  assert.equal(r.after[0].text, 'You found some Coarse Ore!');
  assert.equal(r.floatTexts[0].text, 'Mined Coarse Ore');
  s = setup({att: 16});
  s.draw(0, 0.05);
  r = s.use(3);
  assert.deepEqual(s.hooks, [['CHOPLUMBER', [5]]]);
  assert.equal(r.after[0].text, 'You chop 5 lumber!');
  assert.equal(r.floatTexts[0].text, 'Chopped 5 lumber!');
  s.tick(501);
  s.draw(0, 0.2);
  s.use(3);
  s.tick(501);
  s.draw(0, 0.9);
  s.use(3);
  assert.deepEqual(
    s.session.inventory.items.map(i => [i.objectId, i.value]),
    [[215, 9]],
    '5 + 3 + 1 lumber on one stack',
  );
  s.tick(501);
  s.draw(0.99);
  assert.equal(lines(s.use(3))[0], "You chop at the tree's trunk but end up with nothing but splinters.");
});

test('success chance is 20 + Level/5 percent', () => {
  // Level 5: 21%. Int(0.20*100)+1 = 21 succeeds, 22 fails.
  let s = setup({att: 13, level: 5});
  s.draw(0.2, 0.9);
  assert.equal(s.use(1).actorEvent, 'player-skill');
  s = setup({att: 13, level: 5});
  s.draw(0.21);
  assert.equal(s.use(1).actorEvent, undefined);
  // Level 255: 71%, and no more experience.
  s = setup({att: 13, level: 255});
  s.draw(0.7, 0.9);
  assert.equal(s.use(1).actorEvent, 'player-skill');
  assert.deepEqual(readSkill(s.session, 1), {level: 255, experience: 0});
});

test('other skills run SKILL<n> and still cost energy; cooking, enchanting and smithing are not listed (they do nothing)', () => {
  const s = setup({energy: 3});
  const r = s.use(4);
  assert.equal(r.ok, true);
  assert.deepEqual(s.hooks, [['SKILL4', []]]);
  assert.equal(s.session.state.energy, 0);
  assert.deepEqual(
    s.skills.describe(s.session).map(k => k.name),
    ['Fishing', 'Mining', 'Lumberjacking'],
  );
  assert.deepEqual(
    s.skills.describe({...s.session, access: 1}).map(k => k.name),
    ['Fishing', 'Mining', 'Lumberjacking'],
  );
  assert.deepEqual(s.skills.describe(s.session)[0], {
    id: 1,
    name: 'Fishing',
    level: 0,
    experience: 0,
    next: 0,
    description: 'Catch Fish or whatever else may be lurking in the water.',
  });
});

test('skill levels: Int(5*Level^1.3) experience per level, SetPlayerSkillLevel resets experience', () => {
  assert.deepEqual([0, 1, 2, 10, 100].map(nextSkillLevel), [0, 5, 12, 99, 1990]);
  const session = {};
  assert.equal(giveSkillExp(session, 2, 1)?.text, 'Your mining skill has increased to level 1!');
  for (let i = 0; i < 4; i++) assert.equal(giveSkillExp(session, 2, 1), null);
  assert.equal(giveSkillExp(session, 2, 1)?.text, 'Your mining skill has increased to level 2!');
  assert.equal(giveSkillExp(session, 7, 100)?.text, undefined, 'skills 7-10 level silently');
  assert.deepEqual(readSkill(session, 7), {level: 1, experience: 0});
  assert.equal(setSkillLevel(session, 3, 40)?.text, 'Your lumberjacking skill has increased to level 40!');
  assert.equal(setSkillLevel(session, 3, 256), null);
  assert.equal(setSkillLevel(session, 11, 1), null);
  assert.equal(validSkills(session.skills), true);
  for (const bad of [
    [],
    {0: {level: 1, experience: 0}},
    {1: {level: 256, experience: 0}},
    {1: {level: 1, experience: -1}},
    {1: 5},
    {1: {level: 1, experience: 0, x: 1}},
  ])
    assert.equal(validSkills(bad), false, JSON.stringify(bad));
});

const CRLF = lines => lines.join('\r\n');
test('live: /api/skill chops lumber in Crendale, other players see the swing and float text, and skills persist', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'skills-')), 'save.json');
  let api = await start(t, {saveFile});
  const a = await player(t, api, 'Woodcutter'),
    b = await player(t, api, 'Onlooker');
  api.internals.commit(a.id, () => {
    Object.assign(a.session.state, {...at(1, 1, 1), direction: 0, energy: 20});
    return {ok: true};
  });
  api.internals.commit(b.id, () => {
    Object.assign(b.session.state, {...at(1, 3, 3)});
    return {ok: true};
  });
  await settle();
  for (const body of [{}, {skillId: 0}, {skillId: 11}, {skillId: '3'}, {skillId: 3, amount: 5}])
    assert.equal(
      (await api.post('/api/skill', {sessionId: a.id, ...body})).status,
      400,
      JSON.stringify(body),
    );
  const queue = [0, 0.5],
    skills = api.internals.skills;
  skills.rng = () => (queue.length ? queue.shift() : 0.99);
  const before = b.events.length;
  const r = await api.post('/api/skill', {sessionId: a.id, skillId: 3});
  assert.equal(r.status, 200);
  await until(
    () =>
      a.session.inventory.items.some(i => i.objectId === 215) &&
      b.events.slice(before).some(e => e.type === 'float.text') &&
      b.events.slice(before).some(e => e.type === 'actor.attack') &&
      a.notices().includes('You chop 1 lumber!'),
  );
  assert.ok(
    a.session.inventory.items.some(i => i.objectId === 215 && i.value === 1),
    'one lumber',
  );
  assert.equal(a.session.state.energy, 15);
  assert.deepEqual(readSkill(a.session, 3), {level: 1, experience: 0});
  const seen = b.events.slice(before);
  assert.ok(
    seen.some(e => e.type === 'float.text' && e.event.text === 'Chopped 1 lumber!'),
    'float text reaches the map',
  );
  assert.ok(
    seen.some(e => e.type === 'actor.attack' && e.kind === 'skill'),
    'the swing reaches the map',
  );
  assert.ok(a.notices().includes('Your lumberjacking skill has increased to level 1!'));
  assert.ok(a.notices().includes('You chop 1 lumber!'));
  assert.ok(
    a.notices().indexOf('Your lumberjacking skill has increased to level 1!') <
      a.notices().indexOf('You chop 1 lumber!'),
  );
  assert.ok(
    a.events.some(e => e.type === 'skills.update'),
    'the skills panel updates over the event stream',
  );
  const state = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': a.id}}).then(r => r.json());
  assert.deepEqual(
    state.skills.find(s => s.id === 3),
    {
      id: 3,
      name: 'Lumberjacking',
      level: 1,
      experience: 0,
      next: 5,
      description: 'Chop trees to get lumber.',
    },
  );
  await api.stop();
  api = await start(t, {saveFile});
  const back = await player(t, api, 'Woodcutter', {username: a.username, register: false});
  assert.deepEqual(readSkill(back.session, 3), {level: 1, experience: 0}, 'saved with the character');
});

test('live: skill and magic natives keep level and experience like the original', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Skill Tester');
  gm.session.access = 2;
  const source = CRLF([
    'Sub Main(Player As Long)',
    '  GivePlayerSkillExp(Player, 1, 1)',
    '  GivePlayerSkillExp(Player, 1, 3)',
    '  PlayerMessage(Player, Str(GetPlayerSkillLevel(Player, 1)), White)',
    '  SetPlayerSkillLevel(Player, 2, 9)',
    '  PlayerMessage(Player, Str(GetPlayerSkillLevel(Player, 2)), White)',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'SKILLTEST', source})).status,
    200,
  );
  const r = api.internals.combatEngine.runHook(gm.session, 'SKILLTEST', []);
  assert.equal(r.error, undefined);
  assert.deepEqual(
    r.notices.map(n => n.text),
    ['Your fishing skill has increased to level 1!', '1', 'Your mining skill has increased to level 9!', '9'],
  );
  assert.deepEqual(readSkill(gm.session, 1), {level: 1, experience: 3});
  assert.deepEqual(readSkill(gm.session, 2), {level: 9, experience: 0});
  const magic = CRLF([
    'Sub Main(Player As Long)',
    '  GivePlayerMagicExp(Player, 117, 1)',
    '  GivePlayerMagicExp(Player, 117, 2)',
    '  SetPlayerMagicLevel(Player, 175, 12)',
    '  PlayerMessage(Player, StrCat(Str(GetPlayerMagicLevel(Player, 117)), Str(GetPlayerMagicLevel(Player, 175))), White)',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'MAGICTEST', source: magic}))
      .status,
    200,
  );
  const m = api.internals.combatEngine.runHook(gm.session, 'MAGICTEST', []);
  assert.equal(m.error, undefined);
  const names = JSON.parse(readFileSync(new URL('data/game/extended-catalog.json', ROOT), 'utf8')).tables
      .Magic,
    name = n => names.find(d => d.Number === n).Name;
  assert.deepEqual(
    m.notices.map(n => n.text),
    [`Your ${name(117)} has increased to level 1!`, `Your ${name(175)} has increased to level 12!`, '112'],
  );
  assert.deepEqual(readMagic(gm.session, 117), {level: 1, experience: 2});
  const state = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': gm.id}}).then(r =>
    r.json(),
  );
  for (const spell of state.spells.spells)
    assert.equal(
      spell.magicLevel,
      readMagic(gm.session, spell.id).level,
      "the Magic list shows the player's magic level",
    );
});

test('magic levels: spells 1-255 keep level and experience; the level-up line names the spell', () => {
  const session = {};
  assert.equal(giveMagicExp(session, 200, 1, 'Fireball')?.text, 'Your Fireball has increased to level 1!');
  assert.equal(giveMagicExp(session, 200, 4, 'Fireball'), null);
  assert.deepEqual(readMagic(session, 200), {level: 1, experience: 4});
  assert.equal(giveMagicExp(session, 200, 1, 'Fireball')?.text, 'Your Fireball has increased to level 2!');
  assert.deepEqual(readMagic(session, 200), {level: 2, experience: 0});
  assert.equal(setMagicLevel(session, 12, 30, 'Heal')?.text, 'Your Heal has increased to level 30!');
  assert.equal(setMagicLevel(session, 256, 1, 'x'), null);
  assert.equal(giveMagicExp(session, 0, 1, 'x'), null);
  assert.equal(readMagic(session, 256), null);
  assert.equal(validMagic(session.magic), true);
  assert.equal(validMagic({256: {level: 1, experience: 0}}), false);
  assert.equal(readSkill(session, 1).level, 0, 'magic and skills are separate');
});
