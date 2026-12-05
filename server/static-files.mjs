// Static files from memory: ETags, gzip, and brotli made in the background.
import path from 'node:path';
import {ROOT} from './common.mjs';
import {createHash} from 'node:crypto';
import {gzipSync, brotliCompress, constants as zlibConstants} from 'node:zlib';
import {stat, readFile} from 'node:fs/promises';

// Called once by createServer (server.mjs).
export function setupStaticFiles(ctx) {
  const self = {ctx};
  const {publicBundle} = ctx;
  self.staticFiles = new Map();
  return {
    staticEntry: (urlPath, file) => staticEntry(self, urlPath, file),
  };
}

async function staticEntry(self, urlPath, file) {
  const {publicBundle} = self.ctx;

  const fromBundle = publicBundle.get(urlPath),
    full = path.join(ROOT, file[0]);
  const st = fromBundle ? null : await stat(full),
    stamp = fromBundle ? 'bundle' : `${st.size}:${st.mtimeMs}`;
  const hit = self.staticFiles.get(urlPath);
  if (hit?.stamp === stamp) return hit;
  const bytes = fromBundle || (await readFile(full)),
    etag = `"${createHash('sha1').update(bytes).digest('base64url').slice(0, 22)}"`;
  // (uncompressed WAV sounds shrink by ~40% too)
  const text = /^(text\/|application\/(javascript|json)|image\/svg|audio\/wav)/.test(file[1]);
  const big = text && bytes.length > 1024;
  // gzip at once (fast); brotli at its best quality made on the thread pool (~0.6 s for all the
  // code at once on the main thread): served gzipped until it is ready.
  const entry = {stamp, bytes, etag, gzip: big ? gzipSync(bytes, {level: 9}) : null, br: null};
  if (big)
    brotliCompress(
      bytes,
      {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
        },
      },
      (error, z) => {
        if (!error) entry.br = z;
      },
    );
  self.staticFiles.set(urlPath, entry);
  return entry;
}
