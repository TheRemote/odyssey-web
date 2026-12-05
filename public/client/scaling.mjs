// The browser client's scaling (split from public/app.mjs; app.mjs wires the page).
import {$, shown} from '../app.mjs';
import {h} from '../windows.mjs';
import {refresh} from './window-render.mjs';
import {ui} from './state.mjs';

// Canvases get a backing store at the real on-screen resolution so text stays
// sharp; pixel art is still drawn with smoothing off, as before.
let pixelScale = 1;

// [canvas, drawing width, drawing height, width on screen (CSS px)]: each canvas's backing
// store matches its on-screen size, and prepare() scales its drawing to fill it.
const SHARP = [
  ['world', 384, 384, 600],
  ['stats', 175, 45, 350],
  ['inventory', 181, 145, 246],
  ['cur-object', 32, 32, 32],
  ['minimap', 240, 240, 240],
  ['worldmap-canvas', 830, 556, 830],
];

function sharpen(scale) {
  const k = Math.max(1, Math.min(6, scale * (devicePixelRatio || 1)));
  if (Math.abs(k - pixelScale) < 0.01 && $('world').width === Math.round(600 * k)) return;
  pixelScale = k;
  for (const [id, w, h, css] of SHARP) {
    const c = $(id);
    c.width = Math.round(css * k);
    c.height = Math.round(((css * h) / w) * k);
  }
  // Resizing clears the canvases: redraw every panel.
  for (const k of Object.keys(shown)) delete shown[k];
  if (ui.current) refresh();
}

function prepare(context, w, h) {
  const s = context.canvas.width / w;
  context.setTransform(s, 0, 0, s, 0, 0);
  context.imageSmoothingEnabled = false;
  context.clearRect(0, 0, w, h);
}

function fit() {
  const stage = $('stage'),
    frame = $('frame'),
    w = frame.clientWidth || innerWidth,
    hgt = frame.clientHeight || innerHeight;
  let scale = Math.min(w / 1280, hgt / 720);
  if (scale >= 1) scale = Math.max(1, Math.floor(scale * 4) / 4); // crisp quarter steps when there is room
  // Portrait phones: pin to the top so the touch pad has room underneath.
  const top = matchMedia('(pointer: coarse)').matches && hgt - 720 * scale > 220;
  stage.style.top = top ? '0' : '50%';
  stage.style.transformOrigin = top ? 'top center' : 'center center';
  stage.style.transform = `translate(-50%,${top ? '0' : '-50%'}) scale(${scale})`;
  sharpen(scale);
}

export {fit, prepare};
