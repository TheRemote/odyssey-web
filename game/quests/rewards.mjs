// What a quest gives: read from the scripts that complete it (CompleteQuest(Player, n)), the
// literal rewards in the same script: experience (GivePlayerExp, GivePlayerEliteExp), magic and
// skill experience, and objects (GiveObj(Player, object, amount)). A quest finished in more than
// one way (two tiles, an orb run) shows the range. Rewards a script works out at run time
// (a variable amount, a random object) are not listed.
const COMPLETES = /CompleteQuest\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi;
// Amounts in a script; one split by class (If GetPlayerClass … one branch a class) gives a
// player one branch's worth, so its best branch counts, not all of them added up.
const total = (src, re) => [...src.matchAll(re)].reduce((n, m) => n + Number(m[1]), 0);
const sum = (src, re) => {
  const parts = src.split(/If\s+GetPlayerClass\b/i);
  return parts.length > 1 ? Math.max(...parts.map(p => total(p, re))) : total(src, re);
};
// Objects a script hands out: GiveObj(Player, object, amount), or SpawnObject(map, object,
// amount, x, y) dropping it in the reward room. [[object, amount], ...].
export const objectsIn = src => [
  ...[...src.matchAll(/GiveObj\s*\(\s*\w+\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi)].map(m => [
    Number(m[1]),
    Number(m[2]),
  ]),
  ...[...src.matchAll(/SpawnObject\s*\(\s*\w+\s*,\s*(\d+)\s*,\s*(\d+)\s*,/gi)].map(m => [
    Number(m[1]),
    Number(m[2]),
  ]),
];

// sources: [[name, source], ...]; object(id) -> {name, type}. Gives Map(questId -> rewards).
// GiveObj's amount is a count only for money and ammunition (types 6 and 11); for anything
// else it is the object's value (durability), so one is given.
export function questRewards(sources, object = () => null) {
  const runs = new Map();
  for (const [, src] of sources) {
    if (typeof src !== 'string' || !/CompleteQuest/i.test(src)) continue;
    const ids = [...new Set([...src.matchAll(COMPLETES)].map(m => Number(m[1])))];
    if (!ids.length) continue;
    // "If GetPlayerLevel(Player) < N Then GivePlayerExp(…)": experience only below level N.
    const cap =
      /If\s+GetPlayerLevel\s*\(\s*\w+\s*\)\s*<\s*(\d+)\s*Then[\s\S]{0,40}?GivePlayer(?:Elite)?Exp/i.exec(src);
    const run = {
      experience: sum(src, /GivePlayerExp\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi),
      elite: sum(src, /GivePlayerEliteExp\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi),
      magic: sum(src, /GivePlayerMagicExp\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi),
      skill: sum(src, /GivePlayerSkillExp\s*\(\s*\w+\s*,\s*\w+\s*,\s*(\d+)\s*\)/gi),
      below: cap ? Number(cap[1]) : 0,
      objects: objectsIn(src),
    };
    for (const id of ids) (runs.get(id) ?? runs.set(id, []).get(id)).push(run);
  }
  const out = new Map();
  for (const [id, list] of runs) {
    const below = Math.max(0, ...list.map(r => r.below));
    const range = k => {
      const v = list.map(r => r[k]).filter(n => n > 0);
      return v.length ? {min: Math.min(...v), max: Math.max(...v)} : null;
    };
    const objects = new Map();
    for (const r of list)
      for (const [o, given] of r.objects) {
        const def = object(o),
          n = [6, 11].includes(def?.type) ? given : 1;
        const e = objects.get(o) ?? {
          id: o,
          name: def?.name ?? `object ${o}`,
          min: n,
          max: n,
          runs: new Set(),
        };
        e.runs.add(r);
        e.min = Math.min(e.min, n);
        e.max = Math.max(e.max, n);
        objects.set(o, e);
      }
    const rewards = {
      experience: range('experience'),
      below,
      eliteExperience: range('elite'),
      magicExperience: range('magic'),
      skillExperience: range('skill'),
      objects: [...objects.values()].map(({runs, ...o}) => ({...o, some: runs.size < list.length})),
    };
    rewards.text = describe(rewards);
    out.set(id, rewards);
  }
  return out;
}
const amount = r =>
  r.min === r.max
    ? r.min.toLocaleString('en-US')
    : `${r.min.toLocaleString('en-US')}–${r.max.toLocaleString('en-US')}`;
export function describe(r) {
  return [
    r.experience && `${amount(r.experience)} experience${r.below ? ` (below level ${r.below})` : ''}`,
    r.eliteExperience && `${amount(r.eliteExperience)} experience (past level 80)`,
    r.magicExperience && `${amount(r.magicExperience)} magic experience`,
    r.skillExperience && `${amount(r.skillExperience)} skill experience`,
    ...r.objects.filter(o => !o.some).map(o => (o.max > 1 ? `${amount(o)} ${o.name}` : o.name)),
    // Objects only some endings give (one per class, one per path): "one of …".
    ...(() => {
      const some = r.objects.filter(o => o.some).map(o => (o.max > 1 ? `${amount(o)} ${o.name}` : o.name));
      return some.length > 1 ? [`one of: ${some.join(', ')}`] : some.map(n => `possibly ${n}`);
    })(),
  ].filter(Boolean);
}
