import {areaAt} from '../world/map.mjs';
// Guild rules ported from Server/modProcess.bas (opcodes 31-41, ProcessStartNewGuild)
// and modServer.bas CheckGuild, on top of the SharedGuilds record store.
// World limits come from Data.csv: GuildJoinLevel 30, GuildJoinPrice 1000,
// GuildNewLevel 50, GuildNewPrice 999999, GuildMaxMembers 20, ObjMoney 6.
// Ranks: 0 member, 1 veteran, 2 lord, 3 founder. Invites are runtime-only
// (Player.JoinRequest is not saved in the original either).
export const GUILD_RULES = Object.freeze({
  joinLevel: 30,
  joinPrice: 1000,
  newLevel: 50,
  newPrice: 999999,
  maxMembers: 20,
  minMembers: 3,
  declarations: 5,
  money: 6,
  upkeepMembers: 0,
  upkeepSprite: 0,
  hallMembers: 5,
  spritePrice: 100000,
});
const RANKS = ['Member', 'Veteran', 'Lord', 'Founder'];
const MAX = 2147483647;

export class GuildService {
  constructor(store, {rules = GUILD_RULES, npcNames = [], halls = [], maps = null, now = Date.now} = {}) {
    this.store = store;
    this.rules = rules;
    this.npcNames = new Set(npcNames.map(n => String(n).toUpperCase()));
    this.halls = new Map(halls.filter(h => h.name).map(h => [h.id, h]));
    this.maps = maps;
    this.now = now;
    this.invites = new Map(); // session id -> guild id
  }
  validName(name) {
    return (
      typeof name === 'string' &&
      /^[A-Za-z0-9_ ]{1,15}$/.test(name) &&
      name.trim() === name &&
      !/ {2}/.test(name) // no double spaces
    );
  }
  rankName(rank) {
    return RANKS[rank] ?? 'Member';
  }
  gold(session) {
    return session.inventory?.items?.find(i => i.objectId === this.rules.money && !i.equipped) ?? null;
  }
  pay(session, amount) {
    const money = this.gold(session);
    if (!money || money.value < amount) return false;
    money.value -= amount;
    money.quantity = money.value;
    if (money.value <= 0) session.inventory.items = session.inventory.items.filter(i => i !== money);
    return true;
  }
  // The character's level is kept on the inventory (session.character holds class and experience).
  level(session) {
    return session.inventory?.level ?? 0;
  }
  memberSlot(guild, name) {
    return (
      Object.entries(guild.members).find(
        ([, m]) => m.name.toUpperCase() === String(name).toUpperCase(),
      )?.[0] ?? null
    );
  }
  count(guild) {
    return Object.keys(guild.members).length;
  }
  // Sessions keep guild/rank; the guild record is authoritative for membership.
  sync(session) {
    const guild = session.guild > 0 ? this.store.get(session.guild) : null;
    const slot = guild && session.name ? this.memberSlot(guild, session.name) : null;
    if (!guild || slot === null) {
      session.guild = 0;
      session.guildRank = 0;
      return null;
    }
    session.guildRank = guild.members[slot].rank ?? 0;
    session.guildSlot = Number(slot);
    return guild;
  }
  // Read-only view for snapshots (never mutates the session).
  lookup(session) {
    const guild = session.guild > 0 ? this.store.get(session.guild) : null;
    const slot = guild && session.name ? this.memberSlot(guild, session.name) : null;
    return guild && slot !== null ? {guild, rank: guild.members[slot].rank ?? 0} : null;
  }
  describe(session) {
    const found = this.lookup(session),
      guild = found?.guild,
      rank = found?.rank ?? 0;
    const invite = this.invites.get(session.id),
      invitedTo = invite ? this.store.get(invite) : null;
    return {
      guild: guild
        ? {
            id: guild.id,
            name: guild.name,
            bank: guild.bank,
            rank,
            rankName: this.rankName(rank),
            sprite: guild.sprite ?? 0,
            motd: guild.motd ?? '',
            motdBy: guild.motdBy ?? '',
            hall: guild.hall
              ? {id: guild.hall, name: this.halls.get(guild.hall)?.name ?? `Hall ${guild.hall}`}
              : null,
            upkeep: this.upkeep(guild),
            dueDate: guild.dueDate ?? 0,
            kills: guild.kills ?? 0,
            deaths: guild.deaths ?? 0,
            members: Object.entries(guild.members)
              .map(([slot, m]) => ({
                slot: Number(slot),
                name: m.name,
                rank: m.rank ?? 0,
                rankName: this.rankName(m.rank ?? 0),
              }))
              .sort((a, b) => b.rank - a.rank || a.slot - b.slot),
            declarations: (guild.declarations ?? []).map(d => ({
              guild: d.guild,
              name: this.store.get(d.guild)?.name ?? 'Disbanded guild',
              type: d.type,
            })),
          }
        : null,
      invite: invitedTo ? {id: invitedTo.id, name: invitedTo.name} : null,
      hallHere: this.hallInfo(session.state),
      rules: this.rules,
    };
  }
  list() {
    return [...this.store.guilds.values()]
      .map(g => ({id: g.id, name: g.name, members: this.count(g)}))
      .sort((a, b) => a.id - b.id);
  }
  takenName(name, {players = [], accounts = []}) {
    const key = name.toUpperCase();
    if (this.npcNames.has(key)) return true;
    if ([...this.store.guilds.values()].some(g => g.name.toUpperCase() === key)) return true;
    return [...players, ...accounts].some(
      p => String(p?.name ?? p?.characterName ?? '').toUpperCase() === key,
    );
  }
  create(session, name, known) {
    const r = this.rules,
      no = message => ({ok: false, event: 'blocked', message});
    if (!session.character || !session.name) return no('Choose a class and character name first.');
    if (this.sync(session)) return no('You are already in a guild.');
    if (this.level(session) < r.newLevel) return no(`You must be Level ${r.newLevel} to start a guild!`);
    if (!this.validName(name)) return no('Guild names are 1–15 letters, numbers, spaces or underscores.');
    if (this.takenName(name, known))
      return no('That name is already used either by another player or guild.  Please try another.');
    const id = Array.from({length: 255}, (_, i) => i + 1).find(n => !this.store.guilds.has(n));
    if (!id) return no('Too many guilds already exist.  You may join another guild or try again later.');
    if ((this.gold(session)?.value ?? 0) < r.newPrice)
      return no(`Starting a guild costs ${r.newPrice} gold.`);
    this.pay(session, r.newPrice);
    const created = this.store.create({id, name, sprite: 0, bank: 0});
    if (!created.ok) throw new Error(created.message);
    created.guild.members = {0: {name: session.name, rank: 3}};
    session.guild = id;
    session.guildRank = 3;
    session.guildSlot = 0;
    this.invites.delete(session.id);
    return {ok: true, event: 'guild', message: `You have founded the guild "${name}".`};
  }
  // GUILDJOIN / GUILDLEAVE / GUILDINVITE (modProcess.bas Case 31/32/34): run with the player as
  // Parameter(0) once the basic checks pass; a nonzero result (Stop) cancels the action, with no
  // message of its own. this.runHook(session,name) is set by the server (null in unit tests).
  script(session, name) {
    const hook = this.runHook?.(session, name) ?? null;
    if (hook?.error)
      return {
        stop: {
          ok: false,
          event: 'blocked',
          message: 'The guild script stopped with an error; staff can see it in the server log.',
          hook,
        },
      };
    if (hook?.present && hook.value !== 0) return {stop: {ok: true, event: 'guild', message: '', hook}};
    return {hook};
  }
  invite(session, target) {
    const no = message => ({ok: false, event: 'blocked', message});
    const guild = this.sync(session);
    if (!guild) return no('You are not in a guild.');
    if (session.guildRank < 2) return no('Only lords and founders may invite players.');
    const {stop, hook} = this.script(session, 'GUILDINVITE');
    if (stop) return stop;
    const result = this.inviteChecked(session, target, guild, no);
    return hook ? {...result, hook} : result;
  }
  inviteChecked(session, target, guild, no) {
    if (!target || target === session) return no('No such player is connected.');
    if (!target.character || !target.name) return no('That player cannot join a guild yet.');
    if (this.sync(target)) return no(`${target.name} is already in a guild.`);
    this.invites.set(target.id, guild.id);
    return {
      ok: true,
      event: 'guild',
      message: `You invited ${target.name} to join ${guild.name}.`,
      notify: {
        session: target,
        message: `You have been invited to join the guild "${guild.name}". Open Guilds to accept.`,
      },
    };
  }
  join(session) {
    const r = this.rules,
      no = message => ({ok: false, event: 'blocked', message});
    if (this.sync(session)) return no('You are already in a guild.');
    if (this.level(session) < r.joinLevel)
      return no(`You must be at least Level ${r.joinLevel} to join a guild!`);
    const guild = this.store.get(this.invites.get(session.id));
    if (!guild) {
      this.invites.delete(session.id);
      return no('You have not been invited to join any guild.');
    }
    const {stop, hook} = this.script(session, 'GUILDJOIN');
    if (stop) return stop;
    const result = this.joinChecked(session, guild, no, r);
    return hook ? {...result, hook} : result;
  }
  joinChecked(session, guild, no, r) {
    const slot = Array.from({length: r.maxMembers}, (_, i) => i).find(n => !guild.members[n]);
    if (slot === undefined) return no('That guild is full!');
    if (!this.pay(session, r.joinPrice)) return no(`Joining a guild costs ${r.joinPrice} gold.`);
    guild.members[slot] = {name: session.name, rank: 0};
    session.guild = guild.id;
    session.guildRank = 0;
    session.guildSlot = slot;
    this.invites.delete(session.id);
    return {ok: true, event: 'guild', message: `You are now a member of "${guild.name}".`};
  }
  decline(session) {
    this.invites.delete(session.id);
    return {ok: true, event: 'guild', message: 'Invitation declined.'};
  }
  // CheckGuild: fewer than three members disbands the guild.
  check(guild, online) {
    if (this.count(guild) >= this.rules.minMembers) return false;
    this.store.guilds.delete(guild.id);
    for (const g of this.store.guilds.values())
      g.declarations = (g.declarations ?? []).filter(d => d.guild !== guild.id);
    for (const s of online)
      if (s.guild === guild.id) {
        s.guild = 0;
        s.guildRank = 0;
      }
    return true;
  }
  leave(session, online = [], {script = true} = {}) {
    const guild = this.sync(session);
    if (!guild) return {ok: false, event: 'blocked', message: 'You are not in a guild.'};
    if (script) {
      const {stop, hook} = this.script(session, 'GUILDLEAVE');
      if (stop) return stop;
      const result = this.leave(session, online, {script: false});
      return hook ? {...result, hook} : result;
    }
    delete guild.members[this.memberSlot(guild, session.name)];
    session.guild = 0;
    session.guildRank = 0;
    const disbanded = this.check(guild, online);
    return {
      ok: true,
      event: 'guild',
      message: disbanded
        ? `You left ${guild.name}. With fewer than three members it has disbanded.`
        : `You left ${guild.name}.`,
    };
  }
  kick(session, slot, online = []) {
    const no = message => ({ok: false, event: 'blocked', message});
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2) return no('Only lords and founders may remove members.');
    const member = guild.members[slot];
    if (!member) return no('No such member.');
    if ((member.rank ?? 0) > session.guildRank) return no('You cannot remove a higher-ranked member.');
    if (member.name.toUpperCase() === session.name.toUpperCase())
      return no('Use Leave to leave your own guild.');
    delete guild.members[slot];
    for (const s of online)
      if (s.name && s.name.toUpperCase() === member.name.toUpperCase()) {
        s.guild = 0;
        s.guildRank = 0;
      }
    const disbanded = this.check(guild, online);
    return {
      ok: true,
      event: 'guild',
      message: disbanded
        ? `${member.name} was removed; the guild has disbanded.`
        : `${member.name} was removed from the guild.`,
    };
  }
  setRank(session, slot, rank, online = []) {
    const no = message => ({ok: false, event: 'blocked', message});
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2) return no('Only lords and founders may change ranks.');
    if (!Number.isInteger(rank) || rank < 0 || rank > session.guildRank)
      return no('You cannot grant a rank above your own.');
    const member = guild.members[slot];
    if (!member) return no('No such member.');
    if ((member.rank ?? 0) > session.guildRank) return no('You cannot change a higher-ranked member.');
    member.rank = rank;
    for (const s of online)
      if (s.name && s.name.toUpperCase() === member.name.toUpperCase()) s.guildRank = rank;
    return {ok: true, event: 'guild', message: `${member.name} is now a ${this.rankName(rank)}.`};
  }
  payBank(session, amount) {
    const no = message => ({ok: false, event: 'blocked', message});
    const guild = this.sync(session);
    if (!guild) return no('You are not in a guild.');
    if (!Number.isInteger(amount) || amount < 1) return no('Enter an amount of gold.');
    if (!this.pay(session, amount)) return no('You do not have enough gold to do that!');
    guild.bank = Math.min(MAX, guild.bank + amount);
    return {ok: true, event: 'guild', message: `You paid ${amount} gold into the guild bank.`};
  }
  declare(session, targetId, type) {
    const no = message => ({ok: false, event: 'blocked', message});
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2) return no('Only lords and founders may make declarations.');
    if (![0, 1].includes(type)) return no('Invalid declaration.');
    if (targetId === guild.id || !this.store.get(targetId)) return no('No such guild.');
    const list = (guild.declarations ??= []).filter(d => d.guild !== targetId);
    if (list.length >= this.rules.declarations) return no('Your guild already has five declarations.');
    list.push({guild: targetId, type});
    guild.declarations = list;
    return {
      ok: true,
      event: 'guild',
      message: `${type === 1 ? 'War' : 'Alliance'} declared against ${this.store.get(targetId).name}.`,
    };
  }
  undeclare(session, targetId) {
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2)
      return {ok: false, event: 'blocked', message: 'Only lords and founders may make declarations.'};
    guild.declarations = (guild.declarations ?? []).filter(d => d.guild !== targetId);
    return {ok: true, event: 'guild', message: 'Declaration removed.'};
  }

  // ---- Halls (modProcess.bas Case 43/44/47; a map's hall is its touch plate AttData(2)) ----
  // World merge: the hall a player stands in is the touch plate of their area (an
  // original map) on the world map (docs/world-merge.md).
  hallOfMap(state) {
    const map = this.maps?.get(state?.mapId);
    if (!map) return 0;
    const area = areaAt(map, state.x, state.y);
    const plate = (area?.tiles ?? map.tiles).find(t => t.att === 8 && t.attData[2] > 0);
    return plate ? plate.attData[2] : 0;
  }
  hallInfo(state) {
    const id = this.hallOfMap(state),
      hall = this.halls.get(id);
    if (!hall) return null;
    const owner = [...this.store.guilds.values()].find(g => g.hall === id);
    return {
      id,
      name: hall.name,
      price: hall.price,
      upkeep: hall.upkeep,
      owner: owner ? {id: owner.id, name: owner.name} : null,
    };
  }
  buyHall(session) {
    const no = message => ({ok: false, event: 'blocked', message});
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2) return no('Only lords and founders may buy a hall.');
    if (guild.hall > 0)
      return no(
        'Your guild already owns a hall.  You must move out of your old hall before you may purchase a new one.',
      );
    const info = this.hallInfo(session.state);
    if (!info) return no('You are not in a guild hall!');
    if (info.owner) return no('This hall is already owned by another guild.');
    if (this.count(guild) < this.rules.hallMembers)
      return no(
        `You must have atleast ${this.rules.hallMembers} members in your guild before you may do that.`,
      );
    if (guild.bank < info.price)
      return no('Your guild does not have enough money in its bank account to buy this hall.');
    guild.bank -= info.price;
    guild.hall = info.id;
    return {ok: true, event: 'guild', message: `Your guild now owns ${info.name}.`};
  }
  leaveHall(session) {
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2)
      return {ok: false, event: 'blocked', message: 'Only lords and founders may leave the hall.'};
    if (!(guild.hall > 0)) return {ok: false, event: 'blocked', message: 'Your guild does not own a hall.'};
    guild.hall = 0;
    return {ok: true, event: 'guild', message: 'Your guild has moved out of its hall.'};
  }
  // ---- Disband / MOTD / sprite (Case 42, 93, 94, 81) ----
  disband(session, online = []) {
    const guild = this.sync(session);
    if (!guild || session.guildRank !== 3)
      return {ok: false, event: 'blocked', message: 'Only the founder may disband the guild.'};
    this.remove(guild, online);
    return {ok: true, event: 'guild', message: `${guild.name} has been disbanded.`};
  }
  remove(guild, online = []) {
    this.store.guilds.delete(guild.id);
    for (const g of this.store.guilds.values())
      g.declarations = (g.declarations ?? []).filter(d => d.guild !== guild.id);
    for (const s of online)
      if (s.guild === guild.id) {
        s.guild = 0;
        s.guildRank = 0;
      }
  }
  // frmGuild cmdResetStats (opcode 102): the founder resets the guild's kill and
  // death totals; members' personal tallies are kept.
  resetStats(session) {
    const guild = this.sync(session);
    if (!guild || session.guildRank < 3)
      return {ok: false, event: 'blocked', message: 'Only the founder may reset the guild stats.'};
    guild.kills = 0;
    guild.deaths = 0;
    return {ok: true, event: 'guild', message: 'Guild kills and deaths reset.'};
  }
  setMotd(session, text) {
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2)
      return {
        ok: false,
        event: 'blocked',
        message: 'Only lords and founders may set the message of the day.',
      };
    if (typeof text !== 'string' || text.length < 2 || text.length > 255 || /[^\x20-\x7e]/.test(text))
      return {ok: false, event: 'blocked', message: 'Use 2–255 plain characters.'};
    guild.motd = text;
    guild.motdBy = session.name;
    guild.motdDate = this.now();
    return {ok: true, event: 'guild', message: 'Guild message of the day updated.'};
  }
  chooseSprite(session, sprite) {
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2)
      return {ok: false, event: 'blocked', message: 'Only lords and founders may choose a guild sprite.'};
    if (!Number.isInteger(sprite) || sprite < 1 || sprite > 643)
      return {ok: false, event: 'blocked', message: 'Invalid sprite.'};
    if ([...this.store.guilds.values()].some(g => g.sprite === sprite))
      return {ok: false, event: 'blocked', message: 'Another guild already uses that sprite.'};
    if (guild.bank < this.rules.spritePrice)
      return {
        ok: false,
        event: 'blocked',
        message: `A guild sprite costs ${this.rules.spritePrice} gold from the guild bank.`,
      };
    guild.bank -= this.rules.spritePrice;
    guild.sprite = sprite;
    return {ok: true, event: 'guild', message: 'Your guild has a new uniform.'};
  }
  // ---- /guild balance, hallinfo, motd (view), sprite (modProcess.bas Case 46, 47, 94, 95) ----
  balance(session) {
    const guild = this.sync(session);
    if (!guild) return {ok: false, event: 'blocked', message: 'You are not in a guild!'};
    const upkeep = this.upkeep(guild);
    if (guild.bank >= 0)
      return {
        ok: true,
        event: 'guild',
        notices: [
          {
            text: `Your guild has ${guild.bank} gold in the bank.  Your guild upkeep is ${upkeep} per day.`,
            color: 15,
          },
        ],
      };
    const due = new Date((guild.dueDate ?? 0) * 86400000).toLocaleDateString('en-US', {timeZone: 'UTC'});
    return {
      ok: true,
      event: 'guild',
      notices: [
        {
          text: `Your guild owes ${-guild.bank} gold.  This must be payed before ${due} or your guild will be disbanded.  Type '/guild pay <amount>' to pay toward the debt.`,
          color: 15,
        },
      ],
    };
  }
  hallReport(session) {
    const info = this.hallInfo(session.state);
    if (!info) return {ok: false, event: 'blocked', message: 'You are not in a guild hall!'};
    return {
      ok: true,
      event: 'guild',
      notices: [
        info.name,
        info.owner ? `Owned By: ${info.owner.name}` : 'This guild hall is not yet owned!',
        `Cost: ${info.price} gold coins`,
        `Upkeep: ${info.upkeep} gold coins per day`,
      ].map(text => ({text, color: 15})),
    };
  }
  viewMotd(session) {
    const guild = this.sync(session);
    if (!guild) return {ok: false, event: 'blocked', message: 'You are not in a guild!'};
    if (!guild.motd)
      return {
        ok: true,
        event: 'guild',
        notices: [
          {
            text: 'Your guild does not currently have a message of the day.  If you are a lord or a founder, you can set this by typing /guild motd <message>.',
            color: 7,
          },
        ],
      };
    const date = guild.motdDate ? new Date(guild.motdDate).toLocaleDateString('en-US') : '';
    return {
      ok: true,
      event: 'guild',
      notices: [{text: `${session.name} - ${guild.motdBy ?? ''} - ${date} - ${guild.motd}`, color: 14}],
    };
  }
  // SetPlayerSprite Index, 0: back to the guild uniform (clears a script/god sprite override).
  // frmGuild cmdSellSprite (opcode 101): a lord clears the guild's uniform; every
  // member goes back to their own class look.
  clearSprite(session) {
    const guild = this.sync(session);
    if (!guild || session.guildRank < 2)
      return {ok: false, event: 'blocked', message: 'Only lords and founders may clear the guild sprite.'};
    guild.sprite = 0;
    return {ok: true, event: 'guild', message: 'Your guild no longer has a uniform.'};
  }
  restoreSprite(session) {
    if (!this.sync(session)) return {ok: false, event: 'blocked', message: 'You are not in a guild!'};
    delete session.spriteOverride;
    return {ok: true, event: 'guild', message: 'Your guild sprite has been restored'};
  }
  upkeep(guild) {
    return (
      this.count(guild) * this.rules.upkeepMembers +
      (guild.hall > 0 ? (this.halls.get(guild.hall)?.upkeep ?? 0) : 0) +
      (guild.sprite > 0 ? this.rules.upkeepSprite : 0)
    );
  }
  // frmMain.frm new-day processing: unpaid debt past its due date or fewer than three
  // members deletes the guild; otherwise pay upkeep, with two days' grace when in debt.
  newDay(day, online = []) {
    const notices = [];
    for (const guild of [...this.store.guilds.values()]) {
      if (guild.bank < 0 && day >= (guild.dueDate ?? 0)) {
        this.remove(guild, online);
        notices.push({
          guild: guild.id,
          text: `${guild.name} failed to pay its debts and has been disbanded.`,
        });
        continue;
      }
      if (this.count(guild) < this.rules.minMembers) {
        this.remove(guild, online);
        notices.push({guild: guild.id, text: `${guild.name} has been disbanded for lack of members.`});
        continue;
      }
      const wasPaid = guild.bank >= 0;
      guild.bank -= this.upkeep(guild);
      if (wasPaid && guild.bank < 0) guild.dueDate = day + 2;
    }
    return notices;
  }
}
