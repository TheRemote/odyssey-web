// Pages, scripts, art and sounds (from memory, with ETags and compression).
import path from 'node:path';
import {NEXT} from '../context.mjs';
import {PUBLIC, ASSETS, sendRange, ROOT, acceptsBr} from '../common.mjs';

// GET/HEAD for files; NEXT otherwise.
export async function staticRoutes(ctx, h) {
  const {req, res, url} = h;
  const {staticEntry} = ctx;
  if (req.method === 'GET' || req.method === 'HEAD') {
    // /quests/ and /quests/<number>: the quest guide pages (one page, it reads the address).
    let file = PUBLIC.get(/^\/quests(\/(\d{1,5})?)?$/.test(url.pathname) ? '/quests' : url.pathname);
    // Exact filename allowlist: never expose raw DB exports or traversal paths.
    if (!file && url.pathname.startsWith('/assets/')) {
      const name = url.pathname.slice(8);
      if (ASSETS.has(name)) file = [`assets/${name}`, 'image/png'];
    }
    // 4x interface art built by tools/hd_interface.py.
    if (
      !file &&
      /^\/assets\/hd\/(interface|inventory|stats|InterfaceLights|menu)@4x\.webp$/.test(url.pathname)
    )
      file = [url.pathname.slice(1), 'image/webp'];
    // Original client WAVs (DirectXClient/sound1-9.wav, modSound.bas PlayWav).
    if (!file && /^\/sounds\/sound[1-9]\.wav$/.test(url.pathname))
      file = [`assets${url.pathname}`, 'audio/wav'];
    // Original map music (DirectXClient/mus<N>.mid, modMusic.bas PlayMidi).
    // Streamed with byte ranges (the audio element asks for ranges, so a 6-8 MB
    // track plays as it downloads instead of being fetched whole on every zone
    // change); browsers keep it and revalidate (304) so a replaced track reaches
    // everyone at once.
    // Opus (.opus: the Ogg container holding Opus), recorded from Windows' own MIDI synth
    // (tools/record_music_windows.py).
    if (!file && /^\/music\/mus[0-9]{1,2}\.opus$/.test(url.pathname))
      return sendRange(req, res, path.join(ROOT, `assets${url.pathname}`), 'audio/ogg');
    if (file) {
      // Kept in memory with a content ETag (a repeat visit gets 304, not the bytes again) and,
      // for text, a gzipped copy made once. Art and sounds may be kept a day; code and pages
      // are checked each load (cheap with the ETag). An asset replaced on disk is read again.
      const entry = await staticEntry(url.pathname, file);
      const headers = {
        'Content-Type': file[1],
        'Cache-Control':
          file[0].startsWith('assets/') || file[1].startsWith('image/')
            ? 'public, max-age=86400'
            : 'no-cache',
        ETag: entry.etag,
        Vary: 'Accept-Encoding',
      };
      if (req.headers['if-none-match'] === entry.etag) {
        res.writeHead(304, headers);
        return res.end();
      }
      const enc =
        entry.br && acceptsBr(req)
          ? 'br'
          : entry.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
            ? 'gzip'
            : null;
      const bytes = enc === 'br' ? entry.br : enc === 'gzip' ? entry.gzip : entry.bytes;
      res.writeHead(200, {
        ...headers,
        'Content-Length': bytes.length,
        ...(enc ? {'Content-Encoding': enc} : {}),
      });
      return res.end(req.method === 'HEAD' ? undefined : bytes);
    }
  }
  return NEXT;
}
