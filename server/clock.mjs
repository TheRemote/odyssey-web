// The world clock (a 48-minute day), daylight and the weather.

// Called once by createServer (server.mjs).
export function setupClock(ctx) {
  const self = {ctx};
  const {combatEngine} = ctx;
  // ctx.clockEpoch: when hour 0 was (the server sets it from the save, /god time moves it).
  self.DAY_MS = 48 * 60000;
  // The world's weather (a web-port addition): one for the whole world each quarter of a world day
  // (12 real minutes), drawn from the clock, so everyone sees the same and it changes with time.
  // Zones show it in their own way (snow in icy places, sand in deserts: public/fx.mjs).
  self.WEATHERS = [
    ['clear', 55],
    ['rain', 20],
    ['storm', 8],
    ['fog', 17],
  ];
  return {
    applyClock: () => applyClock(self),
    hourAt: (...a) => hourAt(self, ...a),
    hourFor: (light, brightening) => hourFor(self, light, brightening),
    setClock: hour => setClock(self, hour),
    worldClock: () => worldClock(self),
  };
}

function hourAt(self, now = Date.now()) {
  return (((((now - self.ctx.clockEpoch) % self.DAY_MS) + self.DAY_MS) % self.DAY_MS) / self.DAY_MS) * 24;
}

function lightAt(self, hour) {
  return Math.round(80 + 60 * Math.cos((2 * Math.PI * hour) / 24));
}

// The hour a light level is reached: in the morning (brightening) or the afternoon.
function hourFor(self, light, brightening) {
  const t = (Math.acos((Math.max(20, Math.min(140, light)) - 80) / 60) / (2 * Math.PI)) * 24;
  return brightening ? t : 24 - t;
}

function setClock(self, hour) {
  self.ctx.clockEpoch = Date.now() - (hour / 24) * self.DAY_MS;
}

function applyClock(self) {
  const {combatEngine} = self.ctx;

  const hour = hourAt(self),
    light = lightAt(self, hour),
    f = combatEngine.scriptFlags ?? (combatEngine.scriptFlags = {});
  combatEngine.outdoorLight = light;
  f[71] = light;
  f[70] = hour < 12 ? 1 : 0;
}

function weatherAt(self, now = Date.now()) {
  const block = Math.floor((now - self.ctx.clockEpoch) / (self.DAY_MS / 4));
  let h = Math.imul(block ^ 0x9e3779b9, 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  let roll = h % 100;
  for (const [kind, chance] of self.WEATHERS) {
    if (roll < chance) return kind;
    roll -= chance;
  }
  return 'clear';
}

function worldClock(self) {
  const hour = hourAt(self);
  return {hour: Math.floor(hour * 6) / 6, day: hour >= 6 && hour < 18, weather: weatherAt(self)};
}
