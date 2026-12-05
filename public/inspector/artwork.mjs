// The inspector: artwork (inspector.mjs wires the page).
import {h} from './base.mjs';
import {ui} from './state.mjs';

const img = src =>
  new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });

function blackKey(image) {
  const c = document.createElement('canvas');
  c.width = image.naturalWidth;
  c.height = image.naturalHeight;
  const x = c.getContext('2d', {willReadFrequently: true});
  x.drawImage(image, 0, 0);
  const p = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < p.data.length; i += 4)
    if (!p.data[i] && !p.data[i + 1] && !p.data[i + 2]) p.data[i + 3] = 0;
  x.putImageData(p, 0, 0);
  return c;
}

async function loadSheets() {
  const [tiles, sprites, objects, atts] = await Promise.all(
    ['tiles', 'sprites', 'objects', 'atts'].map(n => img(`/assets/${n}_rsc.png`)),
  );
  // Attribute icons are drawn over the map, so their black background is keyed out like the overlays'.
  return {
    tiles,
    overlay: blackKey(tiles),
    sprites: blackKey(sprites),
    objects: blackKey(objects),
    atts: blackKey(atts),
  };
}

function icon(kind, number, size = 24) {
  const c = h('canvas', {width: 32, height: 32});
  c.style.width = c.style.height = size + 'px';
  const x = c.getContext('2d');
  if (kind === 'object' && number > 0)
    x.drawImage(ui.sheets.objects, 0, (number - 1) * 32, 32, 32, 0, 0, 32, 32);
  if (kind === 'sprite' && number > 0)
    x.drawImage(ui.sheets.sprites, 96, (number - 1) * 32, 32, 32, 0, 0, 32, 32);
  if (kind === 'att' && number > 0)
    x.drawImage(
      ui.sheets.atts,
      ((number - 1) % 7) * 32,
      Math.floor((number - 1) / 7) * 32,
      32,
      32,
      0,
      0,
      32,
      32,
    );
  if (kind === 'tile' && number > 0)
    x.drawImage(
      ui.sheets.tiles,
      ((number - 1) % 7) * 32,
      Math.floor((number - 1) / 7) * 32,
      32,
      32,
      0,
      0,
      32,
      32,
    );
  return c;
}

export {icon, loadSheets};
