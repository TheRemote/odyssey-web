// Graphical enhancements (public/fx.mjs): the parts that decide what to draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  skyTint,
  SkyFade,
  zoneWeather,
  overrideOf,
  WEATHER_OVERRIDES,
  CombatFx,
  Transition,
  FX_DEFAULTS,
  FX_LABELS,
  FX_ALWAYS,
  AmbientWeather,
} from '../../public/fx.mjs';

test('the sky: amber at dawn, rosy at dusk, blue at night, clear at noon', () => {
  assert.match(skyTint(6.5), /^rgba\(255,160,70,/);
  assert.match(skyTint(18.5), /^rgba\(255,95,90,/);
  assert.match(skyTint(23), /^rgba\(30,55,140,/);
  assert.match(skyTint(2), /^rgba\(30,55,140,/);
  assert.equal(skyTint(12), null);
});

test("a zone follows the world's weather unless its override says otherwise", () => {
  const o = n => n << 3;
  assert.equal(zoneWeather(0, 'rain'), 'rain');
  assert.equal(zoneWeather(0, 'clear'), null);
  assert.equal(zoneWeather(0, 'fog'), 'fog');
  assert.equal(zoneWeather(o(1), 'storm'), null, 'always clear');
  assert.equal(zoneWeather(o(4), 'clear'), 'fog');
  assert.equal(zoneWeather(o(6), 'clear'), 'snow');
  assert.equal(zoneWeather(o(8), 'rain'), 'snow');
  assert.equal(zoneWeather(o(8), 'clear'), null);
  assert.equal(zoneWeather(o(9), 'storm'), 'sand');
  assert.equal(zoneWeather(o(9), 'rain'), null);
  assert.equal(zoneWeather(o(10), 'clear'), 'mist');
  assert.equal(zoneWeather(o(10) | 1, 'rain'), 'rain', 'the original rain bit does not change the override');
  assert.equal(overrideOf(o(5) | 4 | 1), 5);
  assert.equal(WEATHER_OVERRIDES.length, 11);
});

test('combat effects: a monster that lost health flashes; one gone while hurt fades; a heavy hit reddens the edge', () => {
  const fx = new CombatFx(),
    state = {hp: 100, maxHp: 100};
  fx.update([{instanceId: 'a', hp: 50}], state, 1, 0);
  fx.last.set('a', {frame: {}, x: 0, y: 0, hurt: true});
  fx.update([{instanceId: 'a', hp: 40}], state, 1, 10);
  assert.ok(fx.flash.get('a') > 10, 'flash after damage');
  fx.update([], {hp: 70, maxHp: 100}, 1, 20);
  assert.equal(fx.fades.length, 1, 'killed: fades');
  assert.equal(fx.hurtAt, 20, '30% lost in one go');
  fx.update([], {hp: 69, maxHp: 100}, 2, 30);
  assert.equal(fx.fades.length, 0, 'a new map clears them');
});

test('a warp or a new map starts a fade; walking does not', () => {
  const t = new Transition();
  t.note(1, 10, 10, 0);
  t.note(1, 11, 10, 100);
  assert.equal(t.start, -1e9);
  t.note(1, 40, 10, 200);
  assert.equal(t.start, 200);
  t.note(2, 40, 10, 300);
  assert.equal(t.start, 300);
});

test('every effect has an option, all on by default, and Scale2x smoothing is gone', () => {
  assert.deepEqual([...FX_LABELS.map(([k]) => k), ...FX_ALWAYS].sort(), Object.keys(FX_DEFAULTS).sort());
  assert.ok(Object.values(FX_DEFAULTS).every(Boolean));
  assert.equal('smooth' in FX_DEFAULTS, false);
});

test('weather fades in over about 3 s and away over about 5 s when you leave it', () => {
  const w = new AmbientWeather(),
    ctx = {
      save() {},
      restore() {},
      fillRect() {},
      createRadialGradient: () => ({addColorStop() {}}),
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
    };
  let t = 1000;
  w.draw(ctx, 'fog', t);
  for (let i = 0; i < 40; i++) {
    t += 100;
    w.draw(ctx, 'fog', t);
  }
  assert.equal(w.layers.get('fog').level, 1);
  for (let i = 0; i < 25; i++) {
    t += 100;
    w.draw(ctx, null, t);
  }
  const mid = w.layers.get('fog')?.level;
  assert.ok(mid > 0.4 && mid < 0.6, `half gone after 2.5 s: ${mid}`);
  for (let i = 0; i < 30; i++) {
    t += 100;
    w.draw(ctx, null, t);
  }
  assert.equal(w.layers.has('fog'), false, 'gone after 5 s');
});

test('the sky colour eases out over about 3 s on going into a dark place, and back in', () => {
  const f = new SkyFade();
  let t = 0;
  assert.equal(f.step(true, t), 1);
  for (let i = 0; i < 15; i++) {
    t += 100;
    f.step(false, t);
  }
  const half = f.step(false, t);
  assert.ok(half > 0.3 && half < 0.7, String(half));
  for (let i = 0; i < 20; i++) {
    t += 100;
    f.step(false, t);
  }
  assert.equal(f.step(false, t), 0);
  for (let i = 0; i < 40; i++) {
    t += 100;
    f.step(true, t);
  }
  assert.equal(f.step(true, t), 1);
});

test("water is the map makers' water (ground 10, shore pieces), dust is sand and dirt paths, by tile", async () => {
  const {isWaterTile, dustTile} = await import('../../public/fx.mjs');
  assert.ok(isWaterTile({ground: 10, ground2: 0, bg1: 0}));
  assert.ok(isWaterTile({ground: 30, ground2: 0, bg1: 11}), 'shore piece');
  assert.ok(!isWaterTile({ground: 45, ground2: 0, bg1: 0}), 'blue floor is not water');
  assert.ok(!isWaterTile({ground: 590, ground2: 69, bg1: 0}), 'path with blue flowers');
  assert.ok(dustTile({ground: 30, ground2: 0, bg1: 0}));
  assert.ok(dustTile({ground: 590, ground2: 0, bg1: 69}), 'a dirt path piece');
  assert.ok(!dustTile({ground: 718, ground2: 0, bg1: 0}), 'rock');
  assert.ok(!dustTile({ground: 553, ground2: 0, bg1: 0}), 'wood floor');
});
