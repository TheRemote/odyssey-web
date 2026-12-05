import {readFileSync} from 'fs';

const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const coverage = JSON.parse(readFileSync('qa/scripting/coverage-detail.json'));

const usage = new Map();
for (const n of coverage.natives) {
  if (n.scripts && n.scripts.length > 0) {
    usage.set(n.name.toUpperCase(), n.scripts.length);
  }
}

const content = readFileSync('game/scripting/natives.mjs', 'utf8');

// Parse all add() calls properly - they can span multiple lines
// Strategy: find all add('NAME', ...) calls by scanning
const addCalls = [];
let pos = 0;
while (pos < content.length) {
  const idx = content.indexOf("add('", pos);
  if (idx === -1) break;

  // Find the name
  const nameStart = idx + 5;
  const nameEnd = content.indexOf("'", nameStart);
  if (nameEnd === -1) break;
  const name = content.substring(nameStart, nameEnd);

  // Find the closing ); for this add call
  let parenDepth = 0;
  let braceDepth = 0;
  let inString = false;
  let stringChar = '';
  let endPos = -1;

  for (let i = idx; i < content.length; i++) {
    const ch = content[i];
    const prev = content[i - 1];

    if (inString) {
      if (ch === stringChar && prev !== '\\') {
        inString = false;
      }
    } else if (ch === '"' || ch === "'" || ch === '`') {
      inString = true;
      stringChar = ch;
    } else if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      parenDepth--;
      if (parenDepth === 0) {
        // Check if next non-whitespace is ;
        let j = i + 1;
        while (j < content.length && /\s/.test(content[j])) j++;
        if (content[j] === ';') {
          endPos = j + 1;
          break;
        }
      }
    } else if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      braceDepth--;
    }
  }

  if (endPos > idx) {
    const impl = content.substring(idx, endPos);
    addCalls.push({name, impl});
    pos = endPos;
  } else {
    pos = idx + 1;
  }
}

console.log('Total add() calls found:', addCalls.length);

const stubs = [];
const real = [];

for (const n of corpus.natives) {
  const name = n.name;
  const u = usage.get(name.toUpperCase()) || 0;

  // Find matching add call (case-insensitive)
  const match = addCalls.find(ac => ac.name.toUpperCase() === name.toUpperCase());

  if (match) {
    const impl = match.impl;
    // Check if it's a stub - returns 0/empty string/throws without real logic
    const isStub =
      (impl.includes('return 0;') || impl.includes('return 0 }') || impl.match(/return\s+0[;\}]/)) &&
      !impl.includes('Math.') &&
      !impl.includes('c.session') &&
      !impl.includes('object') &&
      !impl.includes('bag(') &&
      !impl.includes('flag') &&
      !impl.includes('readMap') &&
      !impl.includes('monster') &&
      !impl.includes('item') &&
      !impl.includes('character') &&
      !impl.includes('guild') &&
      !impl.includes('affix') &&
      !impl.includes('defs') &&
      !impl.includes('engine') &&
      !impl.includes('ansiText') &&
      !impl.includes('queueMessage') &&
      !impl.includes('playingOwner') &&
      !impl.includes('writeFlag') &&
      !impl.includes('ownedGround') &&
      !impl.includes('equippedAt') &&
      !impl.includes('characterEngine') &&
      !impl.includes('tileAt') &&
      !impl.includes('effectiveTile') &&
      !impl.includes('liveActors') &&
      !impl.includes('monsterAt') &&
      !impl.includes('messageRecipient') &&
      !impl.includes('validXY') &&
      !impl.includes('monsterDefs') &&
      !impl.includes('baseSprite') &&
      !impl.includes('guildSprite') &&
      !impl.includes('bank') &&
      !impl.includes('ground') &&
      !impl.includes('death') &&
      !impl.includes('maps') &&
      !impl.includes('maps') &&
      !impl.includes('.hp') &&
      !impl.includes('.mana') &&
      !impl.includes('.energy') &&
      !impl.includes('.x') &&
      !impl.includes('.y') &&
      !impl.includes('.mapId') &&
      !impl.includes('.direction') &&
      !impl.includes('.sprite') &&
      !impl.includes('.guild') &&
      !impl.includes('.classId') &&
      !impl.includes('.level') &&
      !impl.includes('.experience') &&
      !impl.includes('.name') &&
      !impl.includes('.user') &&
      !impl.includes('.access') &&
      !impl.includes('.status') &&
      !impl.includes('.gender') &&
      !impl.includes('.bank') &&
      !impl.includes('.value') &&
      !impl.includes('.quantity') &&
      !impl.includes('.durability') &&
      !impl.includes('.prefix') &&
      !impl.includes('.suffix') &&
      !impl.includes('.slot') &&
      !impl.includes('.objectId') &&
      !impl.includes('.equipped') &&
      !impl.includes('affixes') &&
      !impl.includes('objects') &&
      !impl.includes('KEYS') &&
      !impl.includes('validFlags') &&
      !impl.includes('Date.now');

    // Also consider it a stub if it throws "Unsupported" or returns empty string with no logic
    if (impl.includes('Unsupported native') || impl.includes('Unsupported') || impl.includes("return ''")) {
      // but check if it has real logic before the return
      const beforeReturn = impl.split('return')[0];
      if (
        !beforeReturn.includes('c.') &&
        !beforeReturn.includes('bag') &&
        !beforeReturn.includes('session') &&
        !beforeReturn.includes('readMap') &&
        !beforeReturn.includes('object') &&
        !beforeReturn.includes('monster') &&
        !beforeReturn.includes('guild') &&
        !beforeReturn.includes('affix')
      ) {
        stubs.push({name, usage: u, impl: impl.substring(0, 200).replace(/\n/g, ' ')});
      } else {
        real.push({name, usage: u, impl: impl.substring(0, 200).replace(/\n/g, ' ')});
      }
    } else if (isStub) {
      stubs.push({name, usage: u, impl: impl.substring(0, 200).replace(/\n/g, ' ')});
    } else {
      real.push({name, usage: u, impl: impl.substring(0, 200).replace(/\n/g, ' ')});
    }
  } else {
    stubs.push({name, usage: u, impl: 'NOT FOUND IN EXPANSION'});
  }
}

console.log('\n=== STUBS (' + stubs.length + ') ===');
stubs.sort((a, b) => b.usage - a.usage);
for (const s of stubs) {
  console.log('  ' + s.name + ': ' + s.usage + ' scripts - ' + s.impl.substring(0, 150));
}

console.log('\n=== REAL (' + real.length + ') ===');
real.sort((a, b) => b.usage - a.usage);
for (const r of real) {
  console.log('  ' + r.name + ': ' + r.usage + ' scripts');
}
