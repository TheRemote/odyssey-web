// Quest rewards are read from the scripts that complete each quest (game/quests/rewards.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {questRewards} from '../../game/quests/rewards.mjs';

const objects=new Map([[6,{name:'Gold Coins',type:6}],[2,{name:'Battle Axe',type:1}]]);
test('experience, objects and ranges from the completing scripts',()=>{
  const r=questRewards([
    ['MAP1_1_1','CompleteQuest(Player, 3)\nGivePlayerExp(Player, 50000)\nGiveObj(Player, 6, 500)\nGiveObj(Player, 2, 120)'],
    ['MAP1_1_2','CompleteQuest(Player, 3)\nGivePlayerExp(Player, 50000)\nGivePlayerExp(Player, 30000)\nGiveObj(Player, 6, 900)'],
    ['OTHER','GivePlayerExp(Player, 1)'],
  ],id=>objects.get(id));
  assert.deepEqual(r.get(3).text,['50,000–80,000 experience','500–900 Gold Coins','Battle Axe']);
  assert.equal(r.size,1,'a script that completes no quest gives no quest anything');
});
