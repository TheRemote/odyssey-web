// Player-facing name selection, not the unrestricted script SetPlayerName native.
// Server/modProcess.bas:778-793; ValidName at modServer.bas:1567-1579.
export class CharacterIdentity {
  constructor({npcs = []} = {}) {
    this.npcs = new Set(npcs.map(n => n.name.toUpperCase()));
  }
  normalize(value) {
    if (typeof value !== 'string') return null;
    // VB Trim$ removes ASCII spaces only, not tabs or Unicode whitespace.
    const name = value.replace(/^ +| +$/g, '');
    return /^[A-Za-z0-9_ ]{3,15}$/.test(name) ? name : null;
  }
  validDescription(value) {
    return (
      typeof value === 'string' && value.length >= 1 && value.length <= 255 && !/[^\x20-\x7e]/.test(value)
    );
  }
  validStored(session) {
    return (
      (!Object.hasOwn(session, 'name') ||
        (typeof session.name === 'string' && session.name.length <= 4096)) &&
      (!Object.hasOwn(session, 'description') ||
        session.description === '' ||
        this.validDescription(session.description))
    );
  }
  setDescription(session, value) {
    if (!this.validDescription(value))
      return {ok: false, event: 'blocked', message: 'Use 1–255 printable ASCII characters.'};
    if (!session.character || !session.name)
      return {ok: false, event: 'blocked', message: 'Choose a class and public name first.'};
    session.description = value;
    return {ok: true, event: 'described', message: 'Your description has been changed.'};
  }
  describe(session) {
    return {name: session.name ?? null, description: session.description ?? ''};
  }
  choose(session, value, {players = [], accounts = [], guilds = []} = {}) {
    const name = this.normalize(value);
    if (name === null)
      return {
        ok: false,
        event: 'invalidName',
        message: 'Character names must be 3–15 ASCII letters, numbers, spaces or underscores.',
      };
    if (!session.character) return {ok: false, event: 'blocked', message: 'Choose a character class first.'};
    if (session.name)
      return {
        ok: false,
        event: 'blocked',
        message: 'This traveler already has a name. Renaming/recreation is not supported here.',
      };
    const key = name.toUpperCase(),
      sameName = s => typeof s?.name === 'string' && s.name.toUpperCase() === key;
    if (this.npcs.has(key) || guilds.some(sameName))
      return {ok: false, event: 'nameTaken', message: 'That name is reserved by an NPC or guild.'};
    if (
      players.some(s => s !== session && sameName(s)) ||
      accounts.some(acc => acc.player?.accountUsername !== session.accountUsername && sameName(acc.player))
    )
      return {ok: false, event: 'nameTaken', message: 'That character name is already in use.'};
    session.name = name;
    return {ok: true, event: 'named', message: `Your traveler is now ${name}.`};
  }
}
