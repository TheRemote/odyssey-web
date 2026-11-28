import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCharacter,playerSprite} from '../../public/character.mjs';
import {sampleActor} from '../../public/animation.mjs';

test('server-approved class appearance selects the original atlas row in every facing direction',()=>{
 assert.equal(playerSprite(null,null),1);assert.equal(playerSprite({classId:2},null),1);
 for(let classId=1;classId<=4;classId++)for(const gender of [0,1])for(let direction=0;direction<4;direction++){
  const sprite=classId*2+gender-1;
  assert.equal(playerSprite({classId},{gender,sprite}),sprite);
  const frame=sampleActor({x:5,y:5,direction,sprite},1000);
  assert.equal(frame.source.y,(sprite-1)*32);assert.equal(frame.source.x,direction*3*32);
 }
 for(const appearance of [{gender:0,sprite:4},{gender:1,sprite:643},{gender:'1',sprite:4}])assert.throws(()=>playerSprite({classId:2},appearance),/appearance/i);
});

test('appearance controls submit only original gender and disappear after one-time selection',t=>{
 // Minimal DOM seam; real canvas/UI behavior is separately candidate-browser tested.
 const original=globalThis.document;
 const element=tag=>({tag,children:[],listeners:{},textContent:'',append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];},addEventListener(type,fn){this.listeners[type]=fn;}});
 globalThis.document={createElement:element};t.after(()=>{globalThis.document=original;});
 const root=element('div'),chosen=[],character={classId:2,className:'Mage',level:1,experience:0,stats:{physicalAttack:10,totalDefense:0,magicDefense:0}};
 renderCharacter(root,{},character,false,()=>{}, {appearance:null,onAppearance:gender=>chosen.push(gender)});
 const walk=n=>[n,...n.children.flatMap(walk)];const buttons=walk(root).filter(n=>n.tag==='button');
 assert.deepEqual(buttons.map(b=>b.textContent),['Male appearance','Female appearance']);
 buttons[1].listeners.click();assert.deepEqual(chosen,[1]);
 renderCharacter(root,{},character,false,()=>{}, {appearance:{gender:1,sprite:4},onAppearance:gender=>chosen.push(gender)});
 assert.equal(walk(root).filter(n=>n.tag==='button').length,0);assert.ok(walk(root).some(n=>/Female/.test(n.textContent)));
});
