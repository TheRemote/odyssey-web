// A spell that kills a monster gives the caster its experience, as a melee kill does: by its
// projectile, or by a script calling MagicAttackMonster / AttackMonster (game/monsters/services.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle, at} from '../helpers/live-world.mjs';
const CRLF = lines => lines.join('\r\n');
const view = (api, p) =>
  fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': p.id}}).then(r => r.json());

test('a magic projectile that kills a monster gives experience', async t => {
  const api = await start(t);
  const caster = await player(t, api, 'Caster');
  caster.session.access = 2;
  const {commit, combatEngine} = api.internals;
  commit(caster.id, () => {
    Object.assign(caster.session.state, {mapId: 1, x: 123, y: 93, direction: 3, hp: 250, maxHp: 250});
    caster.session.character.classId = 2;
    return {ok: true};
  });
  await api.post('/api/inspector/script-save', {
    sessionId: caster.id,
    name: 'SPAWNRAT',
    source: CRLF([
      'Sub Main(Player As Long)',
      '  Dim A As Long',
      '  A = SpawnMonster(GetPlayerMap(Player), 2, GetPlayerX(Player) + 3, GetPlayerY(Player))',
      'End Sub',
    ]),
  });
  await api.post('/api/inspector/script-save', {
    sessionId: caster.id,
    name: 'SPELL117',
    source: CRLF([
      'Sub Main(Player As Long)',
      '  CreatePlayerMagicProjectile(Player, GetPlayerDirection(Player), 10, 250)',
      'End Sub',
    ]),
  });
  commit(caster.id, () => {
    combatEngine.runHook(caster.session, 'SPAWNRAT', []);
    return {ok: true, event: 'test'};
  });
  await settle();
  const before = (await view(api, caster)).character.experience;
  assert.ok(
    (await view(api, caster)).combat.monsters.some(m => m.monsterId === 2),
    'rat spawned',
  );
  const cast = await api.post('/api/cast', {sessionId: caster.id, spellId: 117});
  assert.equal(cast.data.ok, true, JSON.stringify(cast.data).slice(0, 300));
  let s;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 100));
    s = await view(api, caster);
    if (!s.combat.monsters.some(m => m.monsterId === 2)) break;
  }
  assert.ok(!s.combat.monsters.some(m => m.monsterId === 2), 'the rat died');
  assert.ok(s.character.experience > before, `experience ${before} -> ${s.character.experience}`);
});

test('a spell script calling MagicAttackMonster or AttackMonster can kill, and gives experience', async t => {
  for (const fn of ['MagicAttackMonster', 'AttackMonster']) {
    const api = await start(t);
    const caster = await player(t, api, 'Caster');
    caster.session.access = 2;
    const {commit, combatEngine} = api.internals;
    commit(caster.id, () => {
      Object.assign(caster.session.state, {mapId: 6, x: 5, y: 5, direction: 3, hp: 250, maxHp: 250});
      caster.session.character.classId = 2;
      return {ok: true};
    });
    await api.post('/api/inspector/script-save', {
      sessionId: caster.id,
      name: 'SPAWNRAT',
      source: CRLF([
        'Sub Main(Player As Long)',
        '  Dim A As Long',
        '  A = SpawnMonster(GetPlayerMap(Player), 2, GetPlayerX(Player) + 1, GetPlayerY(Player))',
        'End Sub',
      ]),
    });
    const saved = await api.post('/api/inspector/script-save', {
      sessionId: caster.id,
      name: 'SPELL117',
      source: CRLF([
        'Sub Main(Player As Long)',
        '  Dim A As Long',
        '  For A = 0 To 9',
        '    If GetMonsterType(GetPlayerMap(Player), A) = 2 Then ' + fn + '(Player, A, 250)',
        '  Next A',
        'End Sub',
      ]),
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data).slice(0, 300));
    commit(caster.id, () => {
      combatEngine.runHook(caster.session, 'SPAWNRAT', []);
      return {ok: true, event: 'test'};
    });
    await settle();
    const before = (await view(api, caster)).character.experience;
    assert.ok(
      (await view(api, caster)).combat.monsters.some(m => m.monsterId === 2),
      'rat spawned',
    );
    const cast = await api.post('/api/cast', {sessionId: caster.id, spellId: 117});
    assert.equal(cast.data.ok, true, JSON.stringify(cast.data).slice(0, 300));
    await settle();
    const s = await view(api, caster);
    assert.ok(!s.combat.monsters.some(m => m.monsterId === 2), `${fn}: the rat died`);
    assert.ok(s.character.experience > before, `${fn}: experience ${before} -> ${s.character.experience}`);
  }
});
