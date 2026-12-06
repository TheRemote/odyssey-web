// Shared by the server and its route modules: constants, the request-body reader, HTTP helpers.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';

// The repository root (this file is in server/).
export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const TTL = 30 * 24 * 60 * 60 * 1000;
export const MAX_SESSIONS = 10000;
export const DIRECTIONS = new Set(['up', 'down', 'left', 'right']);
export const PUBLIC = new Map([
  ['/inspector/artwork.mjs', ['public/inspector/artwork.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/base.mjs', ['public/inspector/base.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/calls.mjs', ['public/inspector/calls.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/dashboard.mjs', ['public/inspector/dashboard.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/flags.mjs', ['public/inspector/flags.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/helpers.mjs', ['public/inspector/helpers.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-drawing.mjs', ['public/inspector/map-drawing.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-editor.mjs', ['public/inspector/map-editor.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-forms.mjs', ['public/inspector/map-forms.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-panel.mjs', ['public/inspector/map-panel.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-regions.mjs', ['public/inspector/map-regions.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-state.mjs', ['public/inspector/map-state.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-tiles.mjs', ['public/inspector/map-tiles.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-undo.mjs', ['public/inspector/map-undo.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/records.mjs', ['public/inspector/records.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/reports.mjs', ['public/inspector/reports.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/map-fixes.mjs', ['public/inspector/map-fixes.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/scripts.mjs', ['public/inspector/scripts.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/shell.mjs', ['public/inspector/shell.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/state.mjs', ['public/inspector/state.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/vocabulary.mjs', ['public/inspector/vocabulary.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector/world-options.mjs', ['public/inspector/world-options.mjs', 'text/javascript; charset=utf-8']],
  ['/client/calls.mjs', ['public/client/calls.mjs', 'text/javascript; charset=utf-8']],
  ['/client/chat-commands.mjs', ['public/client/chat-commands.mjs', 'text/javascript; charset=utf-8']],
  ['/client/chat-log.mjs', ['public/client/chat-log.mjs', 'text/javascript; charset=utf-8']],
  ['/client/commands.mjs', ['public/client/commands.mjs', 'text/javascript; charset=utf-8']],
  ['/client/connection.mjs', ['public/client/connection.mjs', 'text/javascript; charset=utf-8']],
  ['/client/creation.mjs', ['public/client/creation.mjs', 'text/javascript; charset=utf-8']],
  ['/client/dom.mjs', ['public/client/dom.mjs', 'text/javascript; charset=utf-8']],
  ['/client/getting-around.mjs', ['public/client/getting-around.mjs', 'text/javascript; charset=utf-8']],
  ['/client/hud.mjs', ['public/client/hud.mjs', 'text/javascript; charset=utf-8']],
  ['/client/mouse.mjs', ['public/client/mouse.mjs', 'text/javascript; charset=utf-8']],
  ['/client/page.mjs', ['public/client/page.mjs', 'text/javascript; charset=utf-8']],
  ['/client/panels.mjs', ['public/client/panels.mjs', 'text/javascript; charset=utf-8']],
  ['/client/quests.mjs', ['public/client/quests.mjs', 'text/javascript; charset=utf-8']],
  ['/client/scaling.mjs', ['public/client/scaling.mjs', 'text/javascript; charset=utf-8']],
  ['/client/session.mjs', ['public/client/session.mjs', 'text/javascript; charset=utf-8']],
  ['/client/settings.mjs', ['public/client/settings.mjs', 'text/javascript; charset=utf-8']],
  ['/client/sound.mjs', ['public/client/sound.mjs', 'text/javascript; charset=utf-8']],
  ['/client/state.mjs', ['public/client/state.mjs', 'text/javascript; charset=utf-8']],
  ['/client/status.mjs', ['public/client/status.mjs', 'text/javascript; charset=utf-8']],
  ['/client/utils.mjs', ['public/client/utils.mjs', 'text/javascript; charset=utf-8']],
  ['/client/viewport.mjs', ['public/client/viewport.mjs', 'text/javascript; charset=utf-8']],
  ['/client/window-control.mjs', ['public/client/window-control.mjs', 'text/javascript; charset=utf-8']],
  ['/client/window-render.mjs', ['public/client/window-render.mjs', 'text/javascript; charset=utf-8']],
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/favicon.ico', ['public/favicon.ico', 'image/x-icon']],
  ['/inspector', ['public/inspector.html', 'text/html; charset=utf-8']],
  ['/quests', ['public/quests.html', 'text/html; charset=utf-8']],
  ['/quests.mjs', ['public/quests.mjs', 'text/javascript; charset=utf-8']],
  ['/quests.css', ['public/quests.css', 'text/css; charset=utf-8']],
  ['/inspector.mjs', ['public/inspector.mjs', 'text/javascript; charset=utf-8']],
  ['/inspector.css', ['public/inspector.css', 'text/css; charset=utf-8']],
  ['/style.css', ['public/style.css', 'text/css; charset=utf-8']],
  ['/hud.mjs', ['public/hud.mjs', 'text/javascript; charset=utf-8']],
  ['/visual-effects.mjs', ['public/visual-effects.mjs', 'text/javascript; charset=utf-8']],
  ['/music.mjs', ['public/music.mjs', 'text/javascript; charset=utf-8']],
  ['/lighting.mjs', ['public/lighting.mjs', 'text/javascript; charset=utf-8']],
  ['/windows.mjs', ['public/windows.mjs', 'text/javascript; charset=utf-8']],
  ['/world-map.mjs', ['public/world-map.mjs', 'text/javascript; charset=utf-8']],
  ['/navigation.mjs', ['public/navigation.mjs', 'text/javascript; charset=utf-8']],
  ['/fx.mjs', ['public/fx.mjs', 'text/javascript; charset=utf-8']],
  ['/randomize-tiles.mjs', ['public/randomize-tiles.mjs', 'text/javascript; charset=utf-8']],
  ['/viewport.mjs', ['public/viewport.mjs', 'text/javascript; charset=utf-8']],
  ['/character.mjs', ['public/character.mjs', 'text/javascript; charset=utf-8']],
  ['/app.mjs', ['public/app.mjs', 'text/javascript; charset=utf-8']],
  ['/world-connection.mjs', ['public/world-connection.mjs', 'text/javascript; charset=utf-8']],
  ['/world-protocol.mjs', ['public/world-protocol.mjs', 'text/javascript; charset=utf-8']],
  ['/chat.mjs', ['public/chat.mjs', 'text/javascript; charset=utf-8']],
  ['/password-change.mjs', ['public/password-change.mjs', 'text/javascript; charset=utf-8']],
  ['/animation.mjs', ['public/animation.mjs', 'text/javascript; charset=utf-8']],
  ['/map-animation.mjs', ['public/map-animation.mjs', 'text/javascript; charset=utf-8']],
  ['/movement-input.mjs', ['public/movement-input.mjs', 'text/javascript; charset=utf-8']],
  ['/projectile-effects.mjs', ['public/projectile-effects.mjs', 'text/javascript; charset=utf-8']],
  ['/float-text.mjs', ['public/float-text.mjs', 'text/javascript; charset=utf-8']],
]);
export const ASSETS = new Set([
  'tiles_rsc.png',
  'sprites_rsc.png',
  'objects_rsc.png',
  'effects_rsc.png',
  'interface_rsc.png',
  'stats_rsc.png',
  'inventory_rsc.png',
  'InterfaceLights_rsc.png',
  'menu_rsc.png',
  'wait_rsc.png',
  'hpbar_rsc.png',
  'atts_rsc.png',
]);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export async function body(req, limit = 4096) {
  if (!(req.headers['content-type'] || '').startsWith('application/json'))
    throw new HttpError(415, 'JSON body required.');
  let text = '';
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw new HttpError(413, 'Request too large.');
    text += chunk.toString('utf8');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
    throw new HttpError(400, 'Expected JSON object.');
  return parsed;
}

// Brotli where the browser takes it (smaller than gzip for text); gzip otherwise.
export const acceptsBr = req => /\bbr\b/.test(req.headers['accept-encoding'] ?? '');

// A static file with HTTP byte-range support (RFC 9110 single ranges), streamed from disk.
export async function sendRange(req, res, file, type) {
  let info;
  try {
    info = await stat(file);
  } catch {
    res.writeHead(404, {'Content-Type': 'application/json'});
    return res.end('{"error":"Not found."}');
  }
  const size = info.size,
    etag = `"${size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, no-cache',
    ETag: etag,
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0,
    end = size - 1,
    status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(size - 1, Number(m[2]));
    } else {
      start = Math.max(0, size - Number(m[2]));
    }
    if (start > end || start >= size) {
      res.writeHead(416, {'Content-Range': `bytes */${size}`});
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(file, {start, end})
    .on('error', () => res.destroy())
    .pipe(res);
}

// Requests from another site are refused: a browser names the page's site in Origin on a
// cross-site request (and a page of ours, or a tool, sends none or ours).
export function checkOrigin(req, what = 'requests') {
  if (!req.headers.origin) return;
  let host;
  try {
    host = new URL(req.headers.origin).host;
  } catch {
    throw new HttpError(403, 'Invalid origin.');
  }
  if (host !== req.headers.host) throw new HttpError(403, `Cross-origin ${what} are not permitted.`);
}
