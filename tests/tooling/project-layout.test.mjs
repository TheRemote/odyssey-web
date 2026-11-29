import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const root = new URL('../../', import.meta.url);
const files = directory => readdirSync(directory, {recursive: true, withFileTypes: true})
  .filter(entry => entry.isFile()).map(entry => entry.name);

test('test entry points discover nested JavaScript and Python feature suites', () => {
  const {scripts} = JSON.parse(readFileSync(new URL('package.json', root)));
  assert.equal(scripts.test, 'node --test tests/');
  assert.equal(scripts['test:maps'], 'python -m unittest discover -s tests/maps -v');
});

test('project root and active test names describe features rather than work batches', () => {
  assert.deepEqual(readdirSync(root).filter(name => /^test[-_]|^BATCH|^OVERNIGHT_BATCH/.test(name)), []);
  assert.deepEqual(files(new URL('tests/', root)).filter(name => /batch\d|next[-_]?\d|next-ten|state-twenty|native-twenty|overnight/i.test(name)), []);
  assert.ok(readdirSync(new URL('tools/debug/', root)).length > 0);
});

test('game data lives under data/: runtime data in data/game, original exports in data/source', () => {
  const at = path => new URL(path, root);
  for (const name of ['scripts.json', 'catalog.json', 'monsters.json', 'npcs.json', 'halls.json', 'maps/index.json'])
    assert.ok(readdirSync(at('data/game/' + name.replace(/[^/]+$/, ''))).includes(name.split('/').pop()), `data/game/${name}`);
  for (const name of ['schema.sql', 'tables', 'maps', 'decoded-maps', 'script-memos'])
    assert.ok(readdirSync(at('data/source/')).includes(name), `data/source/${name}`);
  // No data files mixed in with engine code, and no scattered data folders at the root.
  // game/ holds engine modules only, in one folder per domain (chat/, combat/, world/ ...).
  const modules = dir => readdirSync(at(dir), {withFileTypes: true}).flatMap(e => e.isDirectory() ? modules(`${dir}${e.name}/`) : [`${dir}${e.name}`]);
  assert.deepEqual(modules('game/').filter(name => !name.endsWith('.mjs')), []);
  assert.deepEqual(readdirSync(at('game/')).filter(name => name.endsWith('.mjs')), [], 'no loose modules at the top of game/');
  assert.deepEqual(readdirSync(root).filter(name => ['.private', 'maps', 'maps-raw', 'maps-decoded', 'server_schema.sql'].includes(name)), []);
});

