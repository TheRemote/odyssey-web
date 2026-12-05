// Shared guilds engine: global guild state visible to all sessions.
// Original behavior: Server/modDatabase.bas guild operations, modServer.bas guild bank/sprite.
export class SharedGuilds {
  constructor({now = Date.now} = {}) {
    this.guilds = new Map(); // id -> {id,name,sprite,bank,members:{slot->{name,classId,level}},declarations:[{guild,type}]}
    this.nextSlot = new Map(); // id -> next available member slot
    this.now = now;
  }
  validateGuild(data) {
    if (!data || typeof data.id !== 'number' || data.id < 1 || data.id > 255)
      return 'Invalid guild ID (1-255).';
    if (!data.name || typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 32)
      return 'Invalid guild name.';
    if (!Number.isInteger(data.sprite) || data.sprite < 0 || data.sprite > 255)
      return 'Invalid guild sprite.';
    if (!Number.isInteger(data.bank) || data.bank < -2147483648 || data.bank > 2147483647)
      return 'Invalid guild bank.';
    return null;
  }
  create(data) {
    const err = this.validateGuild(data);
    if (err) return {ok: false, message: err};
    if (this.guilds.has(data.id)) return {ok: false, message: 'Guild already exists.'};
    this.guilds.set(data.id, {
      id: data.id,
      name: data.name,
      sprite: data.sprite,
      bank: data.bank,
      members: {},
      declarations: [],
    });
    this.nextSlot.set(data.id, 1);
    return {ok: true, guild: this.guilds.get(data.id)};
  }
  get(id) {
    return this.guilds.get(id) ?? null;
  }
  setBank(id, bank) {
    const guild = this.guilds.get(id);
    if (!guild) return {ok: false, message: 'Guild not found.'};
    if (!Number.isInteger(bank) || bank < -2147483648 || bank > 2147483647)
      return {ok: false, message: 'Invalid bank value.'};
    guild.bank = bank;
    return {ok: true, guild};
  }
  addMember(id, member) {
    const guild = this.guilds.get(id);
    if (!guild) return {ok: false, message: 'Guild not found.'};
    if (
      !member ||
      typeof member.name !== 'string' ||
      !Number.isInteger(member.classId) ||
      member.classId < 1 ||
      member.classId > 4 ||
      !Number.isInteger(member.level) ||
      member.level < 1 ||
      member.level > 80
    )
      return {ok: false, message: 'Invalid member data.'};
    const slot = this.nextSlot.get(id) ?? 1;
    if (slot > 80) return {ok: false, message: 'Guild member slots full.'};
    guild.members[slot] = {name: member.name, classId: member.classId, level: member.level};
    this.nextSlot.set(id, slot + 1);
    return {ok: true, slot};
  }
  removeMember(id, slot) {
    const guild = this.guilds.get(id);
    if (!guild) return {ok: false, message: 'Guild not found.'};
    if (!guild.members[slot]) return {ok: false, message: 'Member not found.'};
    delete guild.members[slot];
    return {ok: true};
  }
  declare(attackerId, targetId, type) {
    if (!this.guilds.has(attackerId)) return {ok: false, message: 'Attacker guild not found.'};
    if (!this.guilds.has(targetId)) return {ok: false, message: 'Target guild not found.'};
    if (!Number.isInteger(type) || type < 1 || type > 2)
      return {ok: false, message: 'Invalid declaration type (1=war, 2=peace).'};
    const attacker = this.guilds.get(attackerId);
    attacker.declarations = attacker.declarations.filter(d => d.guild !== targetId);
    attacker.declarations.push({guild: targetId, type});
    return {ok: true};
  }
  serialize() {
    const out = {};
    for (const [id, guild] of this.guilds) {
      out[id] = JSON.parse(JSON.stringify(guild));
    }
    const slots = {};
    for (const [id, slot] of this.nextSlot) slots[id] = slot;
    return {guilds: out, nextSlot: slots};
  }
  deserialize(data) {
    if (!data) return;
    this.guilds.clear();
    this.nextSlot.clear();
    for (const [id, guild] of Object.entries(data.guilds ?? {})) {
      this.guilds.set(Number(id), guild);
    }
    for (const [id, slot] of Object.entries(data.nextSlot ?? {})) {
      this.nextSlot.set(Number(id), slot);
    }
  }
}
