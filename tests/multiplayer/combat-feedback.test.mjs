// What everyone on the map sees in a fight (DirectXClient modProcess.bas): the
// damage in bright red over the monster you hit or "Miss!" in yellow (packet 44),
// a monster's blows over its victim (111/117) and its attack frame (41/50), and
// /god setmystatus / setstatus name colours (packet 91).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle, at} from '../helpers/live-world.mjs';
import {monsterAttackPose} from '../../public/animation.mjs';
import {FloatTexts} from '../../public/float-text.mjs';

const CRLF = lines => lines.join('\r\n');
const floats = p => p.events.filter(e => e.type === 'float.text').map(e => e.event);
const view = (api, p) =>
  fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': p.id}}).then(r => r.json());

// A Wolf Rat (monster 2) next to the hitter at (5,5) on map 2; a watcher elsewhere on the map.
async function arena(t, options) {
  const api = await start(t, options);
  const hitter = await player(t, api, 'Hitter'),
    watcher = await player(t, api, 'Watcher');
  hitter.session.access = 2;
  const {commit, combatEngine} = api.internals;
  commit(hitter.id, () => {
    Object.assign(hitter.session.state, {...at(2, 5, 5), direction: 3, hp: 250, maxHp: 250});
    return {ok: true};
  });
  commit(watcher.id, () => {
    Object.assign(watcher.session.state, {...at(2, 2, 2)});
    return {ok: true};
  });
  await api.post('/api/inspector/script-save', {
    sessionId: hitter.id,
    name: 'SPAWNRAT',
    source: CRLF([
      'Sub Main(Player As Long)',
      '  Dim A As Long',
      '  A = SpawnMonster(GetPlayerMap(Player), 2, GetPlayerX(Player) + 1, GetPlayerY(Player))',
      'End Sub',
    ]),
  });
  commit(hitter.id, () => {
    combatEngine.runHook(hitter.session, 'SPAWNRAT', []);
    return {ok: true, event: 'test'};
  });
  await settle();
  const monsters = (await view(api, hitter)).combat.monsters,
    rat = monsters.find(m => m.monsterId === 2);
  assert.ok(rat, `the rat spawned: ${JSON.stringify(monsters)}`);
  const attack = () =>
    api.post('/api/combat', {sessionId: hitter.id, action: 'attack', instanceId: rat.instanceId});
  return {api, hitter, watcher, rat, attack, home: at(2, 5, 5)};
}

test('a hit shows its damage over the monster to everyone on the map, even a one-digit number', async t => {
  const {hitter, watcher, rat, attack, home} = await arena(t);
  const r = await attack();
  assert.equal(r.status, 200);
  assert.equal(r.data.event, 'hit');
  await settle();
  for (const p of [hitter, watcher]) {
    const f = floats(p).find(f => f.x === rat.x && f.y === rat.y);
    assert.ok(f, `${p.session.name} sees the damage`);
    assert.equal(f.color, 12);
    assert.match(f.text, /^\d+$/);
    // The client keeps a damage number even when it is a single digit.
    const shown = new FloatTexts();
    shown.accept([{...f, text: '7'}], home.mapId, 0);
    assert.equal(shown.items.length, 1);
  }
  // Script float text still needs two characters, as in the original.
  const shown = new FloatTexts();
  shown.accept([{...at(2, 1, 1), color: 12, text: '7'}], home.mapId, 0);
  assert.equal(shown.items.length, 0);
});

test('a miss shows "Miss!" in yellow over the monster', async t => {
  const {watcher, rat, attack, home} = await arena(t, {random: () => 0});
  const r = await attack();
  assert.equal(r.data.event, 'miss');
  await settle();
  // (The rat may have wandered a tile; the text is where it stood when missed.)
  assert.ok(
    floats(watcher).some(
      f =>
        f.text === 'Miss!' &&
        f.color === 14 &&
        Math.hypot(f.x - home.x, f.y - home.y) <= 2 &&
        !(f.x === home.x && f.y === home.y),
    ),
    JSON.stringify(floats(watcher)),
  );
});

test('a monster striking a player animates on every client and shows the damage over the player', async t => {
  const {api, hitter, watcher, attack, home} = await arena(t);
  await attack(); // it fights back (Target = the player who hit it)
  await attack_until(hitter, 4000);
  const event = hitter.events.find(e => e.type === 'monster.attack' && e.event.outcome === 'hit')?.event;
  assert.ok(event, 'the rat struck');
  assert.equal(event.monsterId, 2);
  assert.ok(Number.isInteger(event.direction));
  const actor = (await view(api, watcher)).combat.monsters.find(m => m.instanceId === event.instanceId);
  assert.ok(
    monsterAttackPose(event, {...actor, mapId: home.mapId}, 1000, new Set()),
    'the client accepts the attack and plays the attack frame',
  );
  assert.ok(
    floats(watcher).some(
      f => f.x === home.x && f.y === home.y && f.color === 12 && f.text === String(event.damage),
    ),
    'the damage shows over the player',
  );
});
async function attack_until(p, ms) {
  for (const end = Date.now() + ms; Date.now() < end && !p.events.some(e => e.type === 'monster.attack');)
    await settle(200);
}

test('/god setmystatus changes your status for you and everyone on the map; the original limits apply', async t => {
  const api = await start(t);
  const me = await player(t, api, 'Status Seeker'),
    other = await player(t, api, 'Onlooker');
  me.session.access = 1;
  for (const p of [me, other])
    api.internals.commit(p.id, () => {
      Object.assign(p.session.state, at(2, p === me ? 3 : 4, 3));
      return {ok: true};
    });
  const god = text => api.post('/api/god', {sessionId: me.id, text});
  assert.equal((await god('setmystatus 21')).data.ok, true);
  await settle();
  assert.equal((await view(api, me)).identity.status, 21, 'your own view');
  // ...and the change is streamed to you (the client redraws your name from it).
  assert.ok(
    me.events.some(e => e.type === 'identity.update' && /"status".*21/.test(JSON.stringify(e))),
    JSON.stringify(me.events.filter(e => e.type === 'identity.update')),
  );
  assert.equal(
    (await view(api, other)).players.find(p => p.name === 'Status Seeker').status,
    21,
    'everyone on the map',
  );
  await god('setmystatus 99');
  assert.equal(me.session.status, 25, 'capped at 25 (hidden)');
  assert.equal((await god('setmystatus 0')).data.ok, false, 'a number above 0 is needed');
  assert.equal(me.session.status, 25);
  assert.equal((await god('setstatus Onlooker 3')).data.ok, false, 'setting someone else needs access 2');
  me.session.access = 2;
  assert.equal((await god('setstatus Onlooker 3')).data.ok, true);
  assert.equal(other.session.status, 3);
  me.session.access = 0;
  assert.equal((await god('setmystatus 4')).data.ok, false, 'players cannot');
});

test('a kill shows the experience gained over the killer, in light magenta, to everyone on the map', async t => {
  const {api, hitter, watcher, rat, attack, home} = await arena(t, {random: () => 0.99});
  // A rat with 1 HP left: the next hit kills it.
  const {combatEngine} = api.internals;
  for (const s of Object.values(combatEngine.shared.maps))
    for (const m of s.monsters ?? []) if (m.instanceId === rat.instanceId) m.hp = 1;
  const before = hitter.session.character.experience;
  const r = await attack();
  assert.equal(r.status, 200);
  assert.equal(r.data.event, 'kill');
  await settle();
  const gained = hitter.session.character.experience - before;
  assert.ok(gained > 0, 'experience was gained');
  for (const p of [hitter, watcher]) {
    const f = floats(p).find(f => f.color === 13);
    assert.ok(f, `${p.session.name} sees the experience float`);
    assert.deepEqual([f.x, f.y, f.text], [home.x, home.y, String(gained)]);
    const shown = new FloatTexts();
    shown.accept([f], home.mapId, 0);
    assert.equal(shown.items.length, 1, 'shown even when one digit');
  }
});

test('clicking a monster names it ("You see a ...!"), as the original left click did', async t => {
  const {api, hitter, rat} = await arena(t);
  const name = api.internals.combatEngine.monsters.get(rat.monsterId).name;
  const r = await api.post('/api/click', {sessionId: hitter.id, x: rat.x, y: rat.y});
  assert.equal(r.status, 200);
  await settle();
  assert.ok(hitter.notices().includes(`You see a ${name}!`), hitter.notices().join('|'));
});

test('attacking where monsters cannot be attacked says so (the original said nothing)', async t => {
  const {api, hitter, attack, home} = await arena(t);
  // Mark the zone the hitter stands in "Can't attack monsters" (zone flag bit 5), as the inspector would.
  const rec = api.internals.packMap(home.mapId),
    inside = z => home.x >= z.x1 && home.x <= z.x2 && home.y >= z.y1 && home.y <= z.y2;
  assert.ok(rec.zones.some(inside), 'the arena has a zone');
  api.internals.saveContent('maps', home.mapId, {
    id: home.mapId,
    name: rec.name,
    width: rec.width,
    height: rec.height,
    zones: rec.zones.map(z => (inside(z) ? {...z, flags: z.flags | 32} : z)),
    npcs: rec.npcs,
    spawns: rec.spawns,
    edges: rec.edges,
    chunks: [],
  });
  await attack();
  await settle();
  assert.ok(hitter.notices().includes('You cannot attack monsters here.'));
});

test('a monster its script will not let you attack says so, unless the script spoke', async t => {
  const {api, hitter, attack} = await arena(t);
  await api.post('/api/inspector/script-save', {
    sessionId: hitter.id,
    name: 'ATTACKMONSTER2',
    source: CRLF(['Function Main(Player As Long) As Long', '  Main = Stop', 'End Function']),
  });
  await attack();
  await settle();
  assert.ok(
    hitter.notices().some(n => /^The .+ cannot be attacked\.$/.test(n)),
    JSON.stringify(hitter.notices()),
  );
});

test('a real kill in a party: the killer and a member nearby each get a share of the experience', async t => {
  const {api, hitter, watcher, rat, attack, home} = await arena(t);
  const slot = p => api.internals.liveRuntime.slot(p.session);
  await api.post('/api/party', {sessionId: hitter.id, action: 'invite', playerId: slot(watcher)});
  await api.post('/api/party', {sessionId: watcher.id, action: 'join'});
  api.internals.commit(watcher.id, () => {
    Object.assign(watcher.session.state, {...home, x: home.x - 2});
    return {ok: true};
  });
  const xp = [hitter, watcher].map(p => p.session.character.experience + p.session.inventory.level * 1e9);
  for (let i = 0; i < 80; i++) {
    const r = await attack();
    if (r.data.event === 'kill') break;
    await settle(60);
  }
  await settle(300);
  const gained = [hitter, watcher].map(
    (p, i) => p.session.character.experience + p.session.inventory.level * 1e9 - xp[i],
  );
  assert.ok(gained[0] > 0 && gained[1] > 0, `both gain: ${gained}`);
  assert.ok(
    watcher.notices().some(n => /experience, shared \(Hitter's kill\)/.test(n)),
    JSON.stringify(watcher.notices().slice(-3)),
  );
});
