// The HTTP server: headers, JSON replies (ETags, compression), read budgets, and the routes in
// order (server/routes/).
import http from 'node:http';
import {NEXT} from './context.mjs';
import {acceptsBr, HttpError} from './common.mjs';
import {accountRoutes} from './routes/account.mjs';
import {brotliCompress, constants as zlibConstants, gzip as gzipAsync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {gameRoutes} from './routes/game.mjs';
import {infoRoutes} from './routes/info.mjs';
import {inspectorRoutes} from './routes/inspector.mjs';
import {staticRoutes} from './routes/static.mjs';

// Called once by createServer (server.mjs); returns the http.Server.
export function setupHttp(ctx) {
  const {anonymousReadBudget, busy, clientIp, contentStore, perf, readBudget, sessions} = ctx;
  const server = http.createServer(async (req, res) => {
    busy(`${req.method} ${(req.url ?? '').split('?')[0]}`);
    res.once('finish', () => perf.idle());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    // The page policy is for documents; API replies (JSON, the event stream) don't need it (it was
    // ~200 bytes on every move's reply).
    if (!(req.url ?? '').startsWith('/api/'))
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
    // Larger replies (the catalog, map list, inspector data) go out gzipped when the browser
    // accepts it; small ones aren't worth compressing.
    function json(status, value) {
      // An inspector reply waits until its saves are on disk (written in the background).
      if ((req.url ?? '').startsWith('/api/inspector/') && (contentStore.writing || contentStore.pending)) {
        contentStore.settled().then(error =>
          error && status < 400
            ? json(500, {
                error: `The change is made in the game but could not be written to disk yet (${error.message}); it is retried, and kept until it is.`,
              })
            : json(status, value),
        );
        return;
      }
      const text = JSON.stringify(value),
        gzip = text.length >= 4096 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      // A larger GET reply (the map list, catalog, quests) carries an ETag: unchanged, the browser's
      // copy is used (304) instead of sending it again.
      if (req.method === 'GET' && status === 200 && text.length >= 4096) {
        const etag = `"${createHash('sha1').update(text).digest('base64url').slice(0, 22)}"`;
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, {'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Accept-Encoding'});
          res.end();
          return;
        }
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, no-cache');
      }
      const head = enc =>
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          ...(res.hasHeader('Cache-Control') ? {} : {'Cache-Control': 'no-store'}),
          ...(enc ? {'Content-Encoding': enc === true ? 'gzip' : enc, Vary: 'Accept-Encoding'} : {}),
        });
      // Compressed on the thread pool (a large reply compressed here held up the whole game).
      if (!gzip) {
        head(false);
        res.end(text);
        return;
      }
      const done = enc => (error, zipped) => {
        if (res.headersSent || res.destroyed) return;
        if (error) {
          head(false);
          res.end(text);
        } else {
          head(enc);
          res.end(zipped);
        }
      };
      if (acceptsBr(req))
        brotliCompress(text, {params: {[zlibConstants.BROTLI_PARAM_QUALITY]: 5}}, done('br'));
      else gzipAsync(text, done('gzip'));
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      // A GET names its session in the X-Session-Id header only: a session in the address would be
      // written to proxy access logs (the event stream uses a one-time ticket instead).
      const sessionParam = () =>
        typeof req.headers['x-session-id'] === 'string' && req.headers['x-session-id']
          ? req.headers['x-session-id']
          : null;
      // moneyObjectId: World.ObjMoney (Gold Coins); other type-6 objects are stackable goods, not money.
      if (req.method === 'GET' && url.pathname.startsWith('/api/')) {
        // (Staff are not limited: the inspector reads many maps and records at once.)
        const sid = sessionParam(),
          staff = sid && (sessions.get(sid)?.access ?? 0) >= 1;
        if (!staff && !(sid ? readBudget.take(sid) : anonymousReadBudget.take(clientIp(req))))
          throw new HttpError(429, 'Too many requests. Slow down.');
      }
      // Each route module answers its own requests; NEXT passes the request on to the next one.
      const request = {json, req, res, sessionParam, url};
      for (const routes of [infoRoutes, accountRoutes, inspectorRoutes, gameRoutes, staticRoutes]) {
        const answer = await routes(ctx, request);
        if (answer !== NEXT) return answer;
      }
      return json(404, {error: 'Not found.'});
    } catch (error) {
      if (!res.headersSent)
        json(error.status || 500, {error: error.status ? error.message : 'Server error.'});
      else res.end();
      if (!error.status) console.error(error);
    }
  });
  // Keep idle connections (Apache's to this server, browsers' between moves) open a minute rather
  // than Node's 5 s, so they are reused instead of set up again; headers must arrive within it.
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  return {server};
}
