// Guild goals (a web-port addition): each guild has a weekly target of monsters defeated by its
// members, set by its size (250 a member, at least 750, at most 5,000). Reaching it pays
// 25 gold a monster of the target into the guild bank, once a week. The guild ranking orders
// guilds by this week's count. Kept on the guild record:
//   guild.weekly = {week:'YYYY-MM-DD' (its Monday, UTC), kills, target, done, last:{week, kills, target, done}|null}

const MAX = 2147483647;
export const weekOf = now => {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
export const targetFor = members => Math.min(5000, Math.max(750, 250 * members));
export const REWARD_PER_KILL = 25;

// The guild's record for this week (a new week starts over and keeps last week's result).
// write false: only read (a ranking outside a change leaves the record alone).
export function weekly(guild, now = Date.now(), {write = true} = {}) {
  const week = weekOf(now),
    members = Object.keys(guild.members ?? {}).length;
  let w = guild.weekly;
  if (!w || typeof w !== 'object' || w.week !== week) {
    const last =
      w && typeof w === 'object' && w.week
        ? {week: w.week, kills: w.kills | 0, target: w.target | 0, done: !!w.done}
        : null;
    w = {week, kills: 0, target: targetFor(members), done: false, last};
    if (write) guild.weekly = w;
  }
  if (!w.done && write) w.target = targetFor(members); // follows the guild's size until reached
  return write ? w : {...w, target: w.done ? w.target : targetFor(members)};
}
// A member defeated a monster. Returns the reward paid when this kill reached the goal, else 0.
export function countKill(guild, now = Date.now()) {
  const w = weekly(guild, now);
  w.kills = Math.min(1e9, w.kills + 1);
  if (w.done || w.kills < w.target) return 0;
  w.done = true;
  const reward = w.target * REWARD_PER_KILL;
  guild.bank = Math.min(MAX, (guild.bank | 0) + reward);
  return reward;
}
// The ranking: every guild by this week's count. fortHolder: the guild id holding Darkcone Fort (or 0).
export function guildRanking(guilds, {now = Date.now(), fortHolder = 0} = {}) {
  return [...guilds]
    .map(g => {
      const w = weekly(g, now, {write: false});
      return {
        id: g.id,
        name: g.name,
        members: Object.keys(g.members ?? {}).length,
        kills: w.kills,
        target: w.target,
        done: w.done,
        fort: g.id === fortHolder,
        last: w.last,
      };
    })
    .sort((a, b) => b.kills - a.kills || a.name.localeCompare(b.name));
}
