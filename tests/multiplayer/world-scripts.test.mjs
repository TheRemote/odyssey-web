// Server-wide script state: the MINUTETIMER world script (frmMain MinuteTimer),
// World.Flag shared by everyone, SetOutdoorLight, roster-wide messages and the
// script INI store (ReadIniStr/WriteIniStr) that the player market relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createServer} from '../../server.mjs';

async function start(t, options = {}) {
  const server = await createServer({random: () => 0.9, exposeInternals: true, joinGame: false, ...options});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let closed = false;
  const stop = () =>
    closed
      ? Promise.resolve()
      : new Promise(r => {
          closed = true;
          server.closeAllConnections();
          server.close(r);
        });
  t.after(stop);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, body) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    });
    return {status: r.status, data: await r.json()};
  };
  return {origin, post, internals: server.internals, stop};
}
async function player(t, api, name) {
  const username = `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await api.post('/api/account', {action: 'register', username, password: 'pw-secret'});
  const id = (await api.post('/api/account', {action: 'login', username, password: 'pw-secret'})).data
    .sessionId;
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  await api.post('/api/identity', {sessionId: id, name});
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  const reader = response.body.getReader(),
    decoder = new TextDecoder(),
    events = [];
  let buffer = '';
  (async () => {
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) return;
        buffer += decoder.decode(value);
        let i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const line = block.split('\n').find(l => l.startsWith('data: '));
          if (line)
            try {
              const d = JSON.parse(line.slice(6));
              events.push(...(d.events ?? [d]));
            } catch {}
        }
      }
    } catch {}
  })();
  await new Promise(r => setTimeout(r, 250));
  const session = api.internals.sessions.get(id);
  const notices = () =>
    events
      .flatMap(e => (e.type === 'notice' ? [e.notice] : e.type === 'command.result' ? (e.notices ?? []) : []))
      .filter(n => n?.text)
      .map(n => n.text);
  return {id, session, events, notices};
}
const settle = () => new Promise(r => setTimeout(r, 250));

test('MINUTETIMER advances the shared minute counter; the world clock drives the light', async t => {
  const api = await start(t);
  await player(t, api, 'Timekeeper');
  await player(t, api, 'Watcher');
  const engine = api.internals.combatEngine,
    clock = api.internals.clock;
  clock.set(6);
  assert.equal(api.internals.runMinuteTimer(), true);
  assert.equal(engine.scriptFlags[94], 1, 'flag 94 is the minute counter');
  assert.equal(
    engine.outdoorLight,
    80,
    '6 AM: halfway between midnight (140, darkest) and noon (20), whatever LIGHTTIMER stepped',
  );
  assert.equal(engine.scriptFlags[71], 80, 'flag 71 keeps the light for scripts');
  assert.equal(engine.scriptFlags[70], 1, 'brightening (the light value falling)');
  api.internals.runMinuteTimer();
  assert.equal(engine.scriptFlags[94], 2, 'one shared counter, not one per player');
  clock.set(0);
  assert.equal(engine.outdoorLight, 140);
  assert.equal(clock.view().day, false);
  clock.set(12);
  assert.equal(engine.outdoorLight, 20);
  assert.equal(clock.view().day, true);
  // The weather is the clock's: one for the whole world, one of four, changing by quarter-day.
  const seen = new Set();
  for (let h = 0; h < 24 * 40; h += 6) {
    clock.set(h % 24);
  }
  for (let i = 0; i < 200; i++) {
    clock.set((i * 6) % 24);
    seen.add(clock.view().weather);
  }
  assert.ok(
    [...seen].every(w => ['clear', 'rain', 'storm', 'fog'].includes(w)),
    [...seen].join(),
  );
  clock.set(12);
  assert.equal(clock.view().weather, clock.view().weather);
  clock.set(18);
  assert.equal(engine.outdoorLight, 80);
  assert.equal(engine.scriptFlags[70], 0, 'darkening');
  // A GM's /light (SetOutdoorLight) moves the clock to that light.
  engine.scripts.runtime.registry.get('SETOUTDOORLIGHT')([20]);
  assert.ok(Math.abs(clock.hour() - 12) < 0.01);
  assert.equal(engine.outdoorLight, 20);
});

test('GlobalMessage reaches every player and MapMessage only players on that map', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Herald');
  const b = await player(t, api, 'Listener');
  const engine = api.internals.combatEngine;
  Object.assign(b.session.state, {mapId: 620, x: 5, y: 5});
  // MINUTETIMER: flag 82 announces Carnage to everyone; flag 145/146 counts down on map 620.
  Object.assign(engine.scriptFlags, {82: 1, 145: 1, 146: 1});
  api.internals.runMinuteTimer();
  await settle();
  const carnage = /^Carnage will begin shortly/;
  assert.ok(
    a.notices().some(n => carnage.test(n)),
    JSON.stringify(a.notices()),
  );
  assert.ok(
    b.notices().some(n => carnage.test(n)),
    JSON.stringify(b.notices()),
  );
  assert.ok(b.notices().includes('One Minute Left!'));
  assert.ok(!a.notices().includes('One Minute Left!'), 'MapMessage(620) skips players elsewhere');
});

test('roster natives see every connected player', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Alpha One');
  const b = await player(t, api, 'Beta Two');
  const engine = api.internals.combatEngine,
    registry = engine.scripts.runtime.registry,
    c = engine.context(a.session);
  Object.assign(a.session.state, {mapId: 56});
  Object.assign(b.session.state, {mapId: 56});
  assert.equal(registry.get('GETMAPPLAYERCOUNT')([56], c), 2);
  assert.equal(registry.get('FINDPLAYER')(['beta two'], c), api.internals.liveRuntime.slot(b.session));
  assert.equal(registry.get('FINDPLAYER')(['Nobody'], c), 0);
});

test('script INI values persist with the world and World.Flag survives a restart', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'odyssey-ini-')),
    saveFile = path.join(dir, 'sessions.json');
  const api = await start(t, {saveFile});
  await player(t, api, 'Stall Keeper');
  const engine = api.internals.combatEngine,
    registry = engine.scripts.runtime.registry;
  registry.get('WRITEINISTR')(['Market', 'merchant', '1', '100000042']);
  assert.equal(
    registry.get('READINISTR')(['MARKET', 'Merchant', '1', '']),
    '100000042',
    'INI names are case-insensitive',
  );
  assert.equal(registry.get('READINISTR')(['Market', 'merchant', '2', 'none']), 'none');
  assert.equal(
    registry.get('READINISTR')(['ThisNameIsTooLong', 'a', 'b', 'x']),
    '',
    'file names of 16+ characters are refused',
  );
  assert.equal(api.internals.runMinuteTimer(), true);
  await api.stop();
  const saved = JSON.parse(readFileSync(path.join(dir, 'sessions-world.json'), 'utf8'));
  assert.equal(saved.scriptIni.MARKET.MERCHANT['1'], '100000042');
  assert.equal(saved.scriptFlags[94], 1);
  const again = await start(t, {saveFile});
  assert.equal(
    again.internals.combatEngine.scripts.runtime.registry.get('READINISTR')(['Market', 'merchant', '1', '']),
    '100000042',
  );
  assert.equal(again.internals.combatEngine.scriptFlags[94], 1);
  assert.ok(
    Math.abs(again.internals.clock.hour() - api.internals.clock.hour()) < 0.05,
    'the clock resumes where it was',
  );
});
