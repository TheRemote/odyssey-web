// Quest rewards are read from the scripts that complete each quest (game/quests/rewards.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {questRewards} from '../../game/quests/rewards.mjs';

const objects = new Map([
  [6, {name: 'Gold Coins', type: 6}],
  [2, {name: 'Battle Axe', type: 1}],
]);
test('experience, objects and ranges from the completing scripts', () => {
  const r = questRewards(
    [
      [
        'MAP1_1_1',
        'CompleteQuest(Player, 3)\nGivePlayerExp(Player, 50000)\nGiveObj(Player, 6, 500)\nGiveObj(Player, 2, 120)',
      ],
      [
        'MAP1_1_2',
        'CompleteQuest(Player, 3)\nGivePlayerExp(Player, 50000)\nGivePlayerExp(Player, 30000)\nGiveObj(Player, 6, 900)',
      ],
      ['OTHER', 'GivePlayerExp(Player, 1)'],
    ],
    id => objects.get(id),
  );
  assert.deepEqual(r.get(3).text, ['50,000–80,000 experience', '500–900 Gold Coins', 'possibly Battle Axe']);
  assert.equal(r.size, 1, 'a script that completes no quest gives no quest anything');
});

test('experience below a level, and one object per ending (SpawnObject)', () => {
  const objects = new Map([
    [207, {name: 'Raven Shroud', type: 3}],
    [208, {name: 'Obsidian Helm', type: 4}],
  ]);
  const end = (o, x) =>
    `CompleteQuest(Player, 8)\nSpawnObject(924, ${o}, 1, ${x}, 1)\nIf GetPlayerLevel(Player) < 70 Then\n  GivePlayerExp(Player, 50000)\nEnd If`;
  const r = questRewards(
    [
      ['MAP924_13_2', end(207, 13)],
      ['MAP924_22_2', end(208, 22)],
    ],
    id => objects.get(id),
  );
  assert.deepEqual(r.get(8).text, [
    '50,000 experience (below level 70)',
    'one of: Raven Shroud, Obsidian Helm',
  ]);
});

test("a script split by class gives one branch's worth, not every branch added up", () => {
  const src = [
    'CompleteQuest(Player, 14)',
    'If GetPlayerClass(Player) = 1 Then',
    '  GivePlayerExp(Player, 50000)',
    '  GivePlayerExp(Player, 50000)',
    'End If',
    'If GetPlayerClass(Player) = 2 Then',
    '  GivePlayerExp(Player, 50000)',
    '  GivePlayerExp(Player, 50000)',
    'End If',
  ].join('\n');
  assert.deepEqual(questRewards([['MAP1826_0_1', src]]).get(14).text, ['100,000 experience']);
});
