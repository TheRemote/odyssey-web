// World events (web-port additions): the board of timed events and bosses players can see, and
// the schedule that opens the arena events on the world clock instead of waiting for a GM.
//
// The board reads the world flags the original scripts keep, all counted in minutes by the
// MINUTETIMER scripts:
//   184, 194  Fire Lord Lavos ascends (LavosTimer)        195  Ancient Battlegrounds guardians (ABtimer)
//   190       Darkcone Fort open for challenge (FortTimer) 193  a guild holds the fort (186: which)
//   189       a fort challenge is under way               89   Solo the Champ (open while over 10)
//   85        ToF Run open                                80   Tournament Arena open
//   82        Carnage waiting room open (1)               122  Odyssey Lottery open
// The schedule: Carnage opens its waiting room at nightfall (18:00) on even world days and starts 3
// minutes later when two or more fighters wait (otherwise it is called off), a different game each
// time (CARNAGE_ORDER); ToF Run opens at dawn (06:00) on odd world days when it is closed. A warning goes out about 5 minutes before Carnage opens.

const DAY_MINUTES = 48; // real minutes in a world day (server.mjs world clock)
// The MINUTETIMER world script runs every SCRIPT_MINUTE_MS (it was every 60 s: with the player base
// small, every script-counted event - Lavos, the fort, Solo the Champ, the lottery - comes round
// less often). Script flags count its runs, so a flag's "minutes" are this many real ones.
export const SCRIPT_MINUTE_MS = 90000;
const REAL_PER_SCRIPT = SCRIPT_MINUTE_MS / 60000;
// Carnage opens on even world days, ToF Run on odd ones (both were every day).
const worldDay = now => Math.floor(now / (DAY_MINUTES * 60000));
export const carnageDay = day => day % 2 === 0;
const PER_HOUR = DAY_MINUTES / 24;
export const NIGHTFALL = 18,
  DAWN = 6,
  CARNAGE_WAIT = 3 * 60000,
  WAITING_ROOM = 68;
// The Carnage games that start from the waiting room (map 68) and make their own teams: a
// different kind each night in turn (free for all, team carnage, capture the flag, dodgeball),
// on one of that kind's arenas.
const CARNAGE_KINDS = Object.freeze({
  ffa: {
    name: 'Free For All Carnage',
    scripts: [
      'carnage',
      'original',
      'original2',
      'ruins',
      'underworld',
      'volcano',
      'chess',
      'pacman',
      'farm',
      'halloween',
      'end',
      'SOC',
    ],
  },
  team: {name: 'Random Team Carnage', scripts: ['city', 'swamp', 'winter', 'space', 'cavern', 'fortress']},
  ctf: {name: 'Capture the Flag', scripts: ['teamfortress']},
  dodgeball: {name: 'Dodgeball', scripts: ['dodgeball']},
});
export const CARNAGE_ORDER = ['ffa', 'team', 'ctf', 'ffa', 'dodgeball', 'team'];
// Tonight's game: the kind by the world day's number, the arena by a hash of it.
export function carnageGame(day) {
  const kind = CARNAGE_ORDER[((day % CARNAGE_ORDER.length) + CARNAGE_ORDER.length) % CARNAGE_ORDER.length],
    k = CARNAGE_KINDS[kind];
  let h = Math.imul((day | 0) ^ 0x5bd1e995, 2654435761) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return {kind, name: k.name, script: k.scripts[h % k.scripts.length]};
}

// Real minutes until the world clock next reads `target` hours.
export const minutesUntil = (hour, target) => {
  const d = (((target - hour) % 24) + 24) % 24;
  return Math.round((d || 24) * PER_HOUR);
};
// Did the clock pass `target` between two readings (it may wrap past midnight)?
export const crossed = (before, after, target) =>
  before === null
    ? false
    : before <= after
      ? before < target && target <= after
      : target > before || target <= after;

// Minutes until MINUTETIMER next opens Solo the Champ: at an hour mark (flag 94, minutes, a
// multiple of 60) when the hour count (flag 98, raised at that mark) is a multiple of 7.
export function champIn(minuteCount, hourCount) {
  let m = minuteCount | 0,
    h = hourCount | 0;
  for (let k = 1; k <= 7 * 60 + 1; k++) {
    m++;
    if (m % 60 === 0) {
      h++;
      if (h % 7 === 0) return k;
    }
  }
  return null;
}

// The board: [{id, name, open, minutes, text}], open events first.
// carnageIn: ms until the open waiting room's game starts (the schedule's), or null.
export function eventBoard(
  flags = {},
  {hour = 12, guildName = () => '', game: game0 = null, carnageIn = null, now = Date.now()} = {},
) {
  const f = i => flags[i] | 0,
    out = [];
  const add = (id, name, open, minutes, text) => out.push({id, name, open, minutes, text});
  const mins = n => `${n} minute${n === 1 ? '' : 's'}`;
  // a script flag's minutes in real minutes
  const real = n => Math.max(1, Math.round(n * REAL_PER_SCRIPT));
  const game = game0 ?? null,
    tonight = game ? ` Tonight: ${game.name}.` : '';
  if (f(82) === 1) {
    const m = carnageIn === null ? null : Math.max(1, Math.ceil(carnageIn / 60000));
    add(
      'carnage',
      'Carnage',
      true,
      m,
      `The waiting room is open: type /carn to join. No items or experience are lost.${tonight}${m ? ` Starts in about ${mins(m)}; it needs at least two fighters, or it is called off.` : ''}`,
    );
  } else {
    // the next nightfall on a Carnage day (every other world day)
    let m = minutesUntil(hour, NIGHTFALL);
    if (!carnageDay(worldDay(now + m * 60000))) m += DAY_MINUTES;
    add(
      'carnage',
      'Carnage',
      false,
      m,
      `Opens at nightfall, in about ${mins(m)}.${m < DAY_MINUTES ? tonight : ''}`,
    );
  }
  if (f(85) > 0)
    add('tof', 'ToF Run', true, real(f(85)), `Open for ${mins(real(f(85)))} more: type /tof to join.`);
  else {
    // the next dawn on a ToF day (the world days Carnage is not on)
    let m = minutesUntil(hour, DAWN);
    if (carnageDay(worldDay(now + m * 60000))) m += DAY_MINUTES;
    add('tof', 'ToF Run', false, m, `Opens at dawn, in about ${mins(m)}.`);
  }
  if (f(89) > 10)
    add(
      'champ',
      'Solo the Champ',
      true,
      real(f(89) - 10),
      `Open for ${mins(real(f(89) - 10))} more: type /champ to join.`,
    );
  else {
    const k = champIn(f(94), f(98));
    if (k !== null) add('champ', 'Solo the Champ', false, real(k), `Opens in about ${mins(real(k))}.`);
  }
  if (f(80) > 0)
    add(
      'tourny',
      'Tournament Arena',
      true,
      null,
      `Open: type /tourny with ${(f(180) || 10000).toLocaleString()} gold to join.`,
    );
  if (f(122) > 0)
    add(
      'lottery',
      'Odyssey Lottery',
      true,
      null,
      `Open: type /lottery with ${(f(124) || 10000).toLocaleString()} gold to play.`,
    );
  for (const i of [184, 194])
    if (f(i) > 0)
      add(
        `lavos${i}`,
        'Fire Lord Lavos',
        false,
        real(f(i)),
        `Ascends from the depths in about ${mins(real(f(i)))}.`,
      );
  // The Ancient Battlegrounds guardians (flag 195) are not listed until that area is ready.
  if (f(189) > 0) add('fort', 'Darkcone Fort', true, null, 'A challenge for the fort is under way.');
  else if (f(193) > 0 && f(186) > 0)
    add(
      'fort',
      'Darkcone Fort',
      false,
      real(f(193)),
      `Held by ${guildName(f(186)) || 'a guild'} for about ${mins(real(f(193)))} more.`,
    );
  else if (f(190) > 0)
    add('fort', 'Darkcone Fort', false, real(f(190)), `Open for challenge in about ${mins(real(f(190)))}.`);
  else add('fort', 'Darkcone Fort', false, null, 'Open for challenge.'); // its resting state: listed last, never the next event
  return out.sort((a, b) => b.open - a.open || (a.minutes ?? 1e9) - (b.minutes ?? 1e9));
}

// The schedule, run once a world minute. ctx: {flags, hour, before (last hour seen or null),
// now (ms), run(name) runs a world script, waiting() counts players in the waiting room,
// announce(text) tells everyone}. state is kept by the caller between runs.
export function runSchedule(state, ctx) {
  const {flags, hour, before, now, run, waiting, announce} = ctx,
    f = i => flags[i] | 0;
  const until = minutesUntil(hour, NIGHTFALL);
  if (
    f(82) === 0 &&
    until <= 6 &&
    until > 4 &&
    carnageDay(worldDay(now + until * 60000)) &&
    state.warned !== Math.floor(now / (DAY_MINUTES * 60000))
  ) {
    state.warned = Math.floor(now / (DAY_MINUTES * 60000));
    announce(`Carnage opens at nightfall, in about ${until} minutes. No items or experience are lost.`);
  }
  // A waiting room open with no start time (a restart while it was open, or a staff /carn host):
  // it gets the usual three minutes, rather than staying open and announcing itself forever.
  if (f(82) === 1 && !state.carnageAt) {
    state.carnageAt = now + CARNAGE_WAIT;
    state.game ??= carnageGame(Math.floor(now / (DAY_MINUTES * 60000)));
  }
  if (crossed(before, hour, NIGHTFALL) && f(82) === 0 && carnageDay(worldDay(now))) {
    state.game = carnageGame(Math.floor(now / (DAY_MINUTES * 60000)));
    run('CARNHOST');
    state.carnageAt = now + CARNAGE_WAIT;
    announce(`Tonight's Carnage is ${state.game.name}. It starts in 3 minutes: type /carn to join.`);
  }
  if (state.carnageAt && now >= state.carnageAt) {
    state.carnageAt = null;
    if (f(82) === 1) {
      if (waiting() >= 2)
        run((state.game ?? carnageGame(Math.floor(now / (DAY_MINUTES * 60000)))).script.toUpperCase());
      else {
        run('CARNHOST');
        announce(
          'Carnage was called off: fewer than two fighters came. It opens again at the next nightfall.',
        );
      }
    }
  }
  if (crossed(before, hour, DAWN) && f(85) === 0 && !carnageDay(worldDay(now))) run('TOFHOST');
  return state;
}

// The badge's summary: the first event, and the names of every other open one.
export function eventSummary(board) {
  if (!board.length) return null;
  const open = board.filter(e => e.open);
  return {...board[0], alsoOpen: open.filter(e => e !== board[0]).map(e => e.name)};
}
