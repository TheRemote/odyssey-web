// Parties: a game system (it was scripts on player flags 201-203 in the original server; those
// scripts and flags are no longer used). Up to 10 players group up: a party list with each
// member's health, mana and whereabouts, a party chat channel, dice rolls for loot, and shared
// experience: a kill's experience is split evenly among the killer and the living members near
// them, with a group bonus (a web-port change: it was a third extra for each member on the map).
// Inviting someone while not in a party starts one; the leader invites, boots and passes the
// lead; a leader who leaves passes it to the next member; a party of one ends. Logging out
// leaves the party. Membership is not saved.
// A kill's experience is split evenly among the killer and the members near them (same map,
// within NEAR tiles, alive, under the level cap), with BONUS more per extra member (at most +50%).
const MAX = 10,
  NEAR = 20,
  BONUS = 0.1;
const GREEN = 2,
  GREY = 7,
  YELLOW = 14,
  WHITE = 15;

export class Parties {
  // players(): {slot: session} of everyone in the game; slot(session): the session's slot.
  constructor({players, slot, mapName = () => ''}) {
    this.players = players;
    this.slotOf = slot;
    this.mapName = mapName;
    this.parties = new Map();
    this.member = new WeakMap();
    this.invited = new WeakMap();
  }

  of(session) {
    const id = this.member.get(session);
    return id ? (this.parties.get(id) ?? null) : null;
  }
  // Loot: 'free' (anyone picks up) or 'turns' (a member's kill drops for the next member in
  // turn, theirs alone for 30 seconds). reservations: ground key -> {session, name, until}.
  setLoot(session, mode) {
    const party = this.of(session);
    if (!party) return this.fail(session, 'You are not in a party.');
    if (party.leader !== session) return this.fail(session, 'You are not Leader of the Party.');
    if (!['free', 'turns'].includes(mode)) return this.fail(session, 'Loot is free or turns.');
    party.loot = mode;
    party.turn = 0;
    return this.out(
      session,
      this.tell(
        party,
        mode === 'turns'
          ? "Party loot: taking turns (a kill's drop is held for the next member for 30 seconds)."
          : 'Party loot: free for all.',
        YELLOW,
      ),
    );
  }
  reserveLoot(killer, key, now = Date.now()) {
    const party = this.of(killer);
    if (!key || !party || party.loot !== 'turns') return null;
    const members = this.members(party);
    if (!members.length) return null;
    const to = members[(party.turn ?? 0) % members.length];
    party.turn = (party.turn ?? 0) + 1;
    (this.reservations ??= new Map()).set(key, {session: to, name: to.name, until: now + 30000});
    for (const [k, r] of this.reservations) if (r.until < now) this.reservations.delete(k);
    return to;
  }
  // Someone else's turn: why this player may not pick it up yet, or null.
  heldFrom(session, key, now = Date.now()) {
    const r = this.reservations?.get(key);
    if (!r || r.until < now || r.session === session) return null;
    return `That belongs to ${r.name} for ${Math.ceil((r.until - now) / 1000)} more seconds (party loot: taking turns).`;
  }
  // A player who logs in is in no party.
  join(session) {
    this.member.delete(session);
    this.invited.delete(session);
  }

  find(name) {
    const want = String(name ?? '')
      .trim()
      .toUpperCase();
    if (!want) return null;
    const all = Object.values(this.players()).filter(s => s.name);
    return (
      all.find(s => s.name.toUpperCase() === want) ??
      all.find(s => s.name.toUpperCase().startsWith(want)) ??
      null
    );
  }
  note(session, text, color = GREY) {
    return {player: this.slotOf(session), text, color};
  }
  // A result: lines for the acting player (notices) and for others (deliveries).
  out(session, lines, ok = true) {
    const own = this.slotOf(session),
      notices = [],
      deliveries = [];
    for (const l of lines)
      (l.player === own ? notices : deliveries).push(l.player === own ? {text: l.text, color: l.color} : l);
    return {ok, event: ok ? 'party' : 'blocked', message: '', notices, deliveries};
  }
  fail(session, text) {
    return this.out(session, [this.note(session, text)], false);
  }
  members(party) {
    return party.members.filter(s => this.slotOf(s) !== null);
  }
  tell(party, text, color = WHITE, except = null) {
    return this.members(party)
      .filter(s => s !== except)
      .map(s => this.note(s, text, color));
  }

  invite(session, target) {
    if (!target || target === session)
      return this.fail(session, target ? 'You cannot invite yourself.' : 'That player is not online.');
    let party = this.of(session);
    if (party && party.leader !== session) return this.fail(session, 'You are not Leader of the Party.');
    if (this.of(target)) return this.fail(session, `${target.name} is already in a Party.`);
    if (party && this.members(party).length >= MAX) return this.fail(session, 'Your Party is full.');
    const lines = [];
    if (!party) {
      let id = 1;
      while (this.parties.has(id)) id++;
      party = {id, leader: session, members: [session]};
      this.parties.set(id, party);
      this.member.set(session, id);
      lines.push(this.note(session, 'You have created a Party!', YELLOW));
    }
    if (this.invited.get(target) === party.id)
      return this.out(session, [
        ...lines,
        this.note(session, `You have already invited ${target.name} to your party.`),
      ]);
    this.invited.set(target, party.id);
    lines.push(
      this.note(session, `You have invited ${target.name} to your Party.`, WHITE),
      this.note(
        target,
        `${session.name} has invited you to their Party. Type /party join or use the Party panel.`,
        WHITE,
      ),
    );
    return this.out(session, lines);
  }
  accept(session) {
    if (this.of(session)) return this.fail(session, 'You are already in a Party.');
    const party = this.parties.get(this.invited.get(session));
    if (!party) {
      this.invited.delete(session);
      return this.fail(session, 'You have not been invited to a Party.');
    }
    if (this.members(party).length >= MAX) return this.fail(session, 'That Party is full.');
    this.invited.delete(session);
    party.members.push(session);
    this.member.set(session, party.id);
    return this.out(session, [
      this.note(session, 'You have joined a Party!', YELLOW),
      ...this.tell(party, `${session.name} has joined your Party.`, WHITE, session),
    ]);
  }
  decline(session) {
    const party = this.parties.get(this.invited.get(session));
    this.invited.delete(session);
    if (!party) return this.fail(session, 'You have not been invited to a Party.');
    return this.out(session, [
      this.note(session, 'You declined the invitation.'),
      this.note(party.leader, `${session.name} declined your invitation.`, WHITE),
    ]);
  }
  // Leaving (or being booted, or logging out): the next member leads; a party of one ends.
  remove(session, {booted = false} = {}) {
    const party = this.of(session);
    if (!party) return [];
    party.members = party.members.filter(s => s !== session);
    this.member.delete(session);
    const lines = booted ? [] : this.tell(party, `${session.name} has left your Party.`);
    const rest = this.members(party);
    if (party.leader === session && rest.length) {
      party.leader = rest[0];
      lines.push(this.note(rest[0], 'You are now Leader of the Party.', WHITE));
    }
    if (rest.length <= 1) {
      for (const s of rest) {
        this.member.delete(s);
        lines.push(this.note(s, 'Your Party has disbanded.'));
      }
      this.parties.delete(party.id);
      for (const s of Object.values(this.players()))
        if (this.invited.get(s) === party.id) this.invited.delete(s);
    }
    return lines;
  }
  leave(session) {
    if (!this.of(session)) return this.fail(session, 'You are not in a Party.');
    return this.out(session, [
      ...this.remove(session),
      this.note(session, 'You are no longer part of any Party.'),
    ]);
  }
  boot(session, target) {
    const party = this.of(session);
    if (!party) return this.fail(session, 'You are not in a Party.');
    if (party.leader !== session) return this.fail(session, 'You are not Leader of the Party.');
    if (!target || this.of(target) !== party || target === session)
      return this.fail(session, 'That player is not in your Party.');
    const lines = this.remove(target, {booted: true});
    return this.out(session, [
      this.note(session, `You have booted ${target.name} from the Party.`, WHITE),
      this.note(target, 'You have been booted from the Party.', WHITE),
      ...lines,
    ]);
  }
  lead(session, target) {
    const party = this.of(session);
    if (!party) return this.fail(session, 'You are not in a Party.');
    if (party.leader !== session) return this.fail(session, 'You are not Leader of the Party.');
    if (!target || this.of(target) !== party || target === session)
      return this.fail(session, 'That player is not in your Party.');
    party.leader = target;
    return this.out(session, [
      this.note(session, `You have made ${target.name} Leader of the Party.`, WHITE),
      this.note(target, 'You are now Leader of the Party.', WHITE),
    ]);
  }
  chat(session, text) {
    const party = this.of(session);
    if (!party) return this.fail(session, 'You are not in a party.');
    text = String(text ?? '').trim();
    if (!text) return this.fail(session, 'You must specify a message!');
    return this.out(session, this.tell(party, `${session.name} -> Party: ${text}`, GREEN));
  }
  // partyroll: the leader rolls 1-100 for everyone; the whole party sees the rolls.
  roll(session, random = Math.random) {
    const party = this.of(session);
    if (!party) return this.fail(session, 'You are not in a party.');
    if (party.leader !== session) return this.fail(session, 'You are not Leader of the Party.');
    const rolls = this.members(party).map(s => `${s.name} - ${Math.floor(random() * 100) + 1}`);
    return this.out(
      session,
      this.members(party).flatMap(s => [
        this.note(s, '=Party Dice Rolls=', YELLOW),
        ...rolls.map(r => this.note(s, r)),
      ]),
    );
  }
  who(session) {
    const party = this.of(session);
    if (!party) return this.fail(session, 'You are not in a party.');
    return this.out(session, [
      this.note(session, '=Party Member List=', YELLOW),
      ...this.members(party).map(s =>
        this.note(session, `${s.name} - ${s.inventory?.level ?? 1}${party.leader === s ? ' - Leader' : ''}`),
      ),
    ]);
  }
  list(session) {
    const parties = [...this.parties.values()].filter(p => this.members(p).length);
    return this.out(session, [
      this.note(session, '==Party List==', WHITE),
      ...parties.map((p, i) =>
        this.note(
          session,
          `${i + 1}. ${this.members(p)
            .map(s => `${s.name}${p.leader === s ? ' (Leader)' : ''}`)
            .join(', ')}`,
          p.id,
        ),
      ),
    ]);
  }
  help(session) {
    return this.out(session, [
      this.note(session, '=Party Help=', YELLOW),
      ...[
        'A Party is a way for players to group together.',
        'Unlike a guild this does not affect how players attack, and a Party will not affect your guild status.',
        'While in a Party players share experience on certain monsters and can chat to other members.',
        'Only the Party Leader can invite new players and there is a maximum of 10 players per Party.',
        'You will leave the Party when you log out, but dying will not affect it.',
        'Commands: /party invite <name>, join, decline, leave, leader <name>, boot <name>, roll, who, list; /p <message> talks to the party.',
      ].map(t => this.note(session, t)),
    ]);
  }
  // /party <word> [name or text]: the COMMAND script's party branch.
  command(session, words, random) {
    const [sub = '', ...rest] = words,
      arg = rest.join(' ').trim(),
      target = () => this.find(arg);
    switch (sub.toLowerCase()) {
      case '':
      case 'help':
        return this.help(session);
      case 'new':
        return this.of(session)
          ? this.fail(session, 'You are already in a Party.')
          : this.out(session, [
              this.note(session, 'Invite someone to start a Party: /party invite <player>.', WHITE),
            ]);
      case 'invite':
        return this.invite(session, target());
      case 'join':
      case 'accept':
        return this.accept(session);
      case 'decline':
        return this.decline(session);
      case 'leave':
        return this.leave(session);
      case 'leader':
        return this.lead(session, target());
      case 'boot':
      case 'kick':
        return this.boot(session, target());
      case 'roll':
        return this.roll(session, random);
      case 'who':
        return this.who(session);
      case 'list':
      case 'all':
        return this.list(session);
      case 'loot':
        return this.setLoot(session, arg.toLowerCase());
      case 'chat':
        return this.chat(session, arg);
      default:
        return this.fail(session, 'Unknown party command. Type /party help.');
    }
  }
  // The split of a kill's experience: {mine: the killer's share, others: [{session, amount}]}.
  // Nothing is granted here. Without a party (or nobody near) the killer gets it all.
  splitKill(killer, def, {maxLevel = 80} = {}) {
    const xp = def?.experience ?? 0,
      cap = def?.flags & 16 ? maxLevel : 80,
      under = s => (s.inventory?.level ?? 1) < cap;
    const party = this.of(killer);
    if (!party || !(xp > 0)) return {mine: under(killer) ? xp : 0, others: []};
    const near = s =>
      s.state.mapId === killer.state.mapId &&
      Math.max(Math.abs(s.state.x - killer.state.x), Math.abs(s.state.y - killer.state.y)) <= NEAR &&
      s.state.hp > 0 &&
      !s.death &&
      s.character;
    const others = this.members(party).filter(s => s !== killer && near(s) && under(s)),
      n = others.length + (under(killer) ? 1 : 0);
    if (!others.length) return {mine: under(killer) ? xp : 0, others: []};
    const total = Math.floor(xp * (1 + Math.min(0.5, BONUS * (n - 1)))),
      each = Math.max(1, Math.floor(total / n));
    return {mine: under(killer) ? each : 0, others: others.map(session => ({session, amount: each}))};
  }
  // Grants the other members' shares (from splitKill); levels them up as the killer would be.
  grantShares(others, {maxLevel = 80, levelUp} = {}) {
    for (const {session: s, amount} of others) {
      const level = s.inventory?.level ?? 1;
      s.character.experience = Math.min(2147483647, s.character.experience + amount);
      if (s.character.experience >= Math.floor(1000 * level ** 1.3) && level < maxLevel) {
        s.inventory.level++;
        s.character.experience = 0;
        levelUp?.(s);
      }
    }
    return others;
  }
  // What the party panel shows this player.
  describe(session) {
    const party = this.of(session),
      inviteId = this.invited.get(session),
      inviter = this.parties.get(inviteId)?.leader;
    const invite = inviter && !party ? {from: inviter.name} : null;
    if (!party) return invite ? {members: [], invite} : null;
    return {
      id: party.id,
      leader: this.slotOf(party.leader),
      loot: party.loot ?? 'free',
      waypoint: party.leader.quests?.waypoint ?? 0,
      invite: null,
      members: this.members(party).map(s => {
        const st = s.state;
        return {
          id: this.slotOf(s),
          name: s.name,
          level: s.inventory?.level ?? 1,
          hp: st.hp,
          maxHp: st.maxHp,
          mana: st.mana,
          maxMana: st.maxMana,
          mapId: st.mapId,
          map: this.mapName(st.mapId),
          x: st.x,
          y: st.y,
          dead: st.hp <= 0 || !!s.death,
        };
      }),
    };
  }
}
