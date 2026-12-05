// The world clock (a 48-minute day), daylight and the weather.

// Called once by createServer (server.mjs).
export function setupClock(ctx) {
  const {combatEngine} = ctx;
  // ctx.clockEpoch: when hour 0 was (the server sets it from the save, /god time moves it).
  const DAY_MS = 48 * 60000;
  const hourAt = (now = Date.now()) =>
    (((((now - ctx.clockEpoch) % DAY_MS) + DAY_MS) % DAY_MS) / DAY_MS) * 24;
  const lightAt = hour => Math.round(80 + 60 * Math.cos((2 * Math.PI * hour) / 24));
  // The hour a light level is reached: in the morning (brightening) or the afternoon.
  const hourFor = (light, brightening) => {
    const t = (Math.acos((Math.max(20, Math.min(140, light)) - 80) / 60) / (2 * Math.PI)) * 24;
    return brightening ? t : 24 - t;
  };
  const setClock = hour => {
    ctx.clockEpoch = Date.now() - (hour / 24) * DAY_MS;
  };
  function applyClock() {
    const hour = hourAt(),
      light = lightAt(hour),
      f = combatEngine.scriptFlags ?? (combatEngine.scriptFlags = {});
    combatEngine.outdoorLight = light;
    f[71] = light;
    f[70] = hour < 12 ? 1 : 0;
  }
  // The world's weather (a web-port addition): one for the whole world each quarter of a world day
  // (12 real minutes), drawn from the clock, so everyone sees the same and it changes with time.
  // Zones show it in their own way (snow in icy places, sand in deserts: public/fx.mjs).
  const WEATHERS = [
    ['clear', 55],
    ['rain', 20],
    ['storm', 8],
    ['fog', 17],
  ];
  function weatherAt(now = Date.now()) {
    const block = Math.floor((now - ctx.clockEpoch) / (DAY_MS / 4));
    let h = Math.imul(block ^ 0x9e3779b9, 2654435761) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 2246822507) >>> 0;
    h ^= h >>> 13;
    let roll = h % 100;
    for (const [kind, chance] of WEATHERS) {
      if (roll < chance) return kind;
      roll -= chance;
    }
    return 'clear';
  }
  function worldClock() {
    const hour = hourAt();
    return {hour: Math.floor(hour * 6) / 6, day: hour >= 6 && hour < 18, weather: weatherAt()};
  }
  return {applyClock, hourAt, hourFor, setClock, worldClock};
}
