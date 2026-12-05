import {tmpdir as osTmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, cpSync, appendFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {createServer} from '../../server.mjs';

const close = server =>
  new Promise(r => {
    server.closeAllConnections();
    server.close(r);
  });
const listen = async options => {
  const server = await createServer(options);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {server, base: `http://127.0.0.1:${server.address().port}`};
};

test('running build keeps its public bundle stable while candidate files change; restart loads changes', async t => {
  const dir = mkdtempSync(path.join(osTmpdir(), 'odyssey-static-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const publicRoot = path.join(dir, 'public');
  cpSync(new URL('../../public/', import.meta.url), publicRoot, {recursive: true});
  let {server, base} = await listen({publicRoot}),
    active = server;
  t.after(async () => {
    if (active) await close(active);
  });
  const original = await (await fetch(base + '/app.mjs')).text();
  appendFileSync(path.join(publicRoot, 'app.mjs'), '\n// candidate bundle fixture\n');
  assert.equal(
    await (await fetch(base + '/app.mjs')).text(),
    original,
    'running bundle must not change underneath the old server API',
  );
  await close(active);
  active = null;
  ({server, base} = await listen({publicRoot}));
  active = server;
  assert.equal(
    await (await fetch(base + '/app.mjs')).text(),
    original + '\n// candidate bundle fixture\n',
    'new build must load the changed bundle',
  );
  assert.equal((await fetch(base + '/game/npcs/bank.mjs')).status, 404);
});
