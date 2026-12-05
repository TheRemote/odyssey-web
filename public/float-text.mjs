// DirectXClient/modProcess.bas:1979-1984 drops payloads with <=1 text byte.
// modOdyssey.bas:1858-1871 / 3001-3015: QBColor, tile anchoring, rise38 draws.
// Existing web renderer's26ms cadence supplies timing; not original font parity.
const colors = [
  '#000000',
  '#000080',
  '#008000',
  '#008080',
  '#800000',
  '#800080',
  '#808000',
  '#c0c0c0',
  '#808080',
  '#0000ff',
  '#00ff00',
  '#00ffff',
  '#ff0000',
  '#ff00ff',
  '#ffff00',
  '#ffffff',
];
export class FloatTexts {
  constructor() {
    this.mapId = null;
    this.items = [];
  }
  accept(effects, mapId, now) {
    if (this.mapId !== mapId) {
      this.items = [];
      this.mapId = mapId;
    }
    this.items = this.items.filter(e => now - e.at < 38 * 26);
    for (const e of effects ?? []) {
      if (this.items.length >= 20) break;
      // Damage numbers (packets 44/111) may be one digit; script float text needs two characters.
      const number = e?.kind === 'number' && typeof e.text === 'string' && /^\d{1,3}$/.test(e.text);
      if (
        e?.mapId !== mapId ||
        ![e.x, e.y].every(v => Number.isInteger(v) && v >= 0 && v <= 65535) ||
        !Number.isInteger(e.color) ||
        !colors[e.color] ||
        typeof e.text !== 'string' ||
        (!number && e.text.length <= 1) ||
        e.text.length > 4096 ||
        // eslint-disable-next-line no-control-regex -- non-ASCII test (the whole 0-127 range is allowed)
        /[^\x00-\x7f]/.test(e.text)
      )
        continue;
      // A big hit (a web-port effect): a damage number well over the recent ones is drawn larger.
      let big = false;
      if (number) {
        const v = Number(e.text);
        this.recent = (this.recent ?? []).slice(-11);
        const avg = this.recent.length ? this.recent.reduce((a, b) => a + b, 0) / this.recent.length : 0;
        big = this.recent.length >= 4 && v >= Math.max(8, avg * 1.6);
        this.recent.push(v);
      }
      this.items.push({...e, at: now, big});
    }
  }
  sample(now, {numbers = true} = {}) {
    return this.items
      .filter(e => now >= e.at && now - e.at < 38 * 26 && (numbers || e.kind !== 'number'))
      .map(e => ({
        text: e.text,
        color: colors[e.color],
        big: e.big,
        age: now - e.at,
        x: e.x * 32 + 16,
        y: e.y * 32 - 32 - Math.floor((now - e.at) / 26),
      }));
  }
  // numbers: false hides damage and experience numbers (Options), keeping script texts and "Miss!".
  // big: big hits drawn larger with a bounce (Options → Graphics, combat effects).
  draw(ctx, now, {numbers = true, big = false} = {}) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const e of this.sample(now, {numbers})) {
      const large = big && e.big,
        bounce = large ? Math.max(0, 1 - e.age / 180) * 6 : 0;
      ctx.font = large ? 'bold 17px sans-serif' : 'bold 12px sans-serif';
      // An outline rather than a drop shadow, and a slight sway as it rises.
      const sway = Math.sin(e.age / 140) * 2;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(e.text, e.x + sway, e.y - bounce, 96);
      ctx.fillStyle = e.color;
      ctx.fillText(e.text, e.x + sway, e.y - bounce, 96);
    }
    ctx.restore();
  }
}
