// Every view field the server sends as a "<field>.update" event is one the client's world
// protocol knows: an unknown event throws in the client and drops the connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('the client knows every component update the server sends', () => {
  // Whitespace removed: the check is about the names, not how the code is laid out.
  const server = readFileSync(new URL('../../game/live/events.mjs', import.meta.url), 'utf8').replace(
    /\s+/g,
    '',
  );
  const client = readFileSync(new URL('../../public/world-protocol.mjs', import.meta.url), 'utf8').replace(
    /\s+/g,
    '',
  );
  const list = server.slice(server.indexOf("for(constkeyof['identity'"));
  const sent = [...list.slice(0, list.indexOf(')')).matchAll(/'(\w+)'/g)].map(m => m[1]);
  assert.ok(sent.includes('clock') && sent.length > 10);
  const known = new Set(
    [...client.match(/constcomponents=\{([^}]+)\}/)[1].matchAll(/(?:'([^']+)'|(\w+)):'(\w+)'/g)].map(
      m => m[3],
    ),
  );
  for (const key of sent) assert.ok(known.has(key), `the client has no handler for ${key}.update`);
});

test('the sign-in form posts (never a GET with the password in the address) and waits for the script', () => {
  const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="account-form" method="post"/);
  assert.match(html, /id="account-login"[^>]*disabled/);
  assert.match(html, /id="account-register"[^>]*disabled/);
});
