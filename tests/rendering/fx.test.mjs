// Graphical enhancements (public/fx.mjs): the parts that decide what to draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import {skyTint,ambientWeather,CombatFx,Transition,FX_DEFAULTS,FX_LABELS} from '../../public/fx.mjs';

test('the sky: amber at dawn, rosy at dusk, blue at night, clear at noon',()=>{
  assert.match(skyTint(6.5),/^rgba\(255,160,70,/);assert.match(skyTint(18.5),/^rgba\(255,95,90,/);
  assert.match(skyTint(23),/^rgba\(30,55,140,/);assert.match(skyTint(2),/^rgba\(30,55,140,/);assert.equal(skyTint(12),null);
});

test('ambient weather is the same for everyone in a zone for 12 minutes, and fits the place',()=>{
  const t=Date.UTC(2026,11,1,12,0,0);
  assert.equal(ambientWeather('City of Crendale',t),ambientWeather('City of Crendale',t+60000));
  const kinds=new Set();for(let i=0;i<400;i++)kinds.add(ambientWeather('Frozen Wastes',t+i*12*60000));
  assert.ok(kinds.has('snow')&&!kinds.has('rain')&&!kinds.has('sand'),[...kinds].join());
  const sand=new Set();for(let i=0;i<400;i++)sand.add(ambientWeather('Desert of Ash',t+i*12*60000));assert.ok(sand.has('sand')&&!sand.has('snow'));
});

test('combat effects: a monster that lost health flashes; one gone while hurt fades; a heavy hit reddens the edge',()=>{
  const fx=new CombatFx(),state={hp:100,maxHp:100};
  fx.update([{instanceId:'a',hp:50}],state,1,0);fx.last.set('a',{frame:{},x:0,y:0,hurt:true});
  fx.update([{instanceId:'a',hp:40}],state,1,10);assert.ok(fx.flash.get('a')>10,'flash after damage');
  fx.update([],{hp:70,maxHp:100},1,20);assert.equal(fx.fades.length,1,'killed: fades');assert.equal(fx.hurtAt,20,'30% lost in one go');
  fx.update([],{hp:69,maxHp:100},2,30);assert.equal(fx.fades.length,0,'a new map clears them');
});

test('a warp or a new map starts a fade; walking does not',()=>{
  const t=new Transition();t.note(1,10,10,0);t.note(1,11,10,100);assert.equal(t.start,-1e9);
  t.note(1,40,10,200);assert.equal(t.start,200);t.note(2,40,10,300);assert.equal(t.start,300);
});

test('every effect has an option, and the memory-hungry smoothing starts off',()=>{
  assert.deepEqual(FX_LABELS.map(([k])=>k).sort(),Object.keys(FX_DEFAULTS).sort());assert.equal(FX_DEFAULTS.smooth,false);
});
