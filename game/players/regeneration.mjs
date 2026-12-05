// frmMain.frm PlayerTimer Interval2000, :1754-1799. No PLAYERREGEN in
// this source roster. No offline catch-up; each active due poll handles one tick.
export class Regeneration {
  constructor(config, policy, {now = Date.now} = {}) {
    if (policy.present.some(n => n.toUpperCase() === 'PLAYERREGEN'))
      throw new Error('Unported PLAYERREGEN hook.');
    this.world = structuredClone(config.world);
    this.now = now;
  }
  advance(s) {
    if (!s.character || s.state.hp <= 0 || s.death) return null;
    const now = this.now();
    if (s.regenAt === undefined) {
      s.regenAt = now + 2000;
      return null;
    }
    if (now < s.regenAt) return null;
    s.regenAt = now + 2000;
    const p = s.state,
      before = [p.hp, p.mana, p.energy];
    if (
      !['hp', 'maxHp', 'mana', 'maxMana', 'energy', 'maxEnergy'].every(
        k => Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= 255,
      )
    )
      return null;
    p.hp = Math.min(p.maxHp, p.hp + Math.floor(this.world.StatEndurance));
    p.energy = Math.min(p.maxEnergy, p.energy + Math.floor((p.hp / p.maxHp) * 4));
    p.mana = Math.min(p.maxMana, p.mana + Math.floor(this.world.StatIntelligence));
    return before.some((n, i) => n !== [p.hp, p.mana, p.energy][i])
      ? {
          ok: true,
          event: 'regenerate',
          message: 'Regenerated HP, mana and energy on the original two-second player timer.',
        }
      : null;
  }
}
