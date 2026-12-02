// Graphical enhancements (public/fx.mjs): the parts that decide what to draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import {skyTint,zoneWeather,CombatFx,Transition,FX_DEFAULTS,FX_LABELS,AmbientWeather} from '../../public/fx.mjs';

test('the sky: amber at dawn, rosy at dusk, blue at night, clear at noon',()=>{
  assert.match(skyTint(6.5),/^rgba\(255,160,70,/);assert.match(skyTint(18.5),/^rgba\(255,95,90,/);
  assert.match(skyTint(23),/^rgba\(30,55,140,/);assert.match(skyTint(2),/^rgba\(30,55,140,/);assert.equal(skyTint(12),null);
});

test('the world\'s weather as each zone shows it',()=>{
  assert.equal(zoneWeather('South of Crendale','rain'),'rain');assert.equal(zoneWeather('City of Crendale','clear'),null);
  assert.equal(zoneWeather('Frozen Wastes','rain'),'snow');assert.equal(zoneWeather('Frozen Wastes','clear'),null);
  assert.equal(zoneWeather('Desert of Ash','rain'),null);assert.equal(zoneWeather('Desert of Ash','storm'),'sand');
  assert.equal(zoneWeather('Haunted Clearing','clear'),'mist');assert.equal(zoneWeather('Undead Graveyard','fog'),'fog');assert.equal(zoneWeather('Anywhere',undefined),null);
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

test('weather fades in over about 3 s and away over about 5 s when you leave it',()=>{
  const w=new AmbientWeather(),ctx={save(){},restore(){},fillRect(){},createRadialGradient:()=>({addColorStop(){}}),beginPath(){},moveTo(){},lineTo(){},stroke(){}};
  let t=1000;w.draw(ctx,'fog',t);for(let i=0;i<40;i++){t+=100;w.draw(ctx,'fog',t);}
  assert.equal(w.layers.get('fog').level,1);
  for(let i=0;i<25;i++){t+=100;w.draw(ctx,null,t);}
  const mid=w.layers.get('fog')?.level;assert.ok(mid>0.4&&mid<0.6,`half gone after 2.5 s: ${mid}`);
  for(let i=0;i<30;i++){t+=100;w.draw(ctx,null,t);}
  assert.equal(w.layers.has('fog'),false,'gone after 5 s');
});
