// The documentation stays usable: every relative link points at a file that exists, and no
// document has ballooned (a bad scripted edit once repeated a paragraph between every character).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync, existsSync} from 'node:fs';
import path from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const docs = ['README.md', 'ROADMAP.md'];
const walk = dir => {
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
    else if (name.endsWith('.md')) docs.push(rel);
  }
};
walk('docs');

test('documentation links resolve and documents stay a sensible size', () => {
  for (const doc of docs) {
    const text = readFileSync(path.join(root, doc), 'utf8');
    assert.ok(text.length < 100_000, `${doc} is ${text.length} characters`);
    for (const [, target] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      assert.ok(existsSync(path.join(root, path.dirname(doc), target)), `${doc} links to missing ${target}`);
    }
  }
});
