import {readFileSync} from 'fs';

const content = readFileSync('game/scripting/natives.mjs', 'utf8');

// Find duplicate add() calls
const addCalls = [];
let pos = 0;
while (pos < content.length) {
  const idx = content.indexOf("add('", pos);
  if (idx === -1) break;
  const nameStart = idx + 5;
  const nameEnd = content.indexOf("'", nameStart);
  if (nameEnd === -1) break;
  const name = content.substring(nameStart, nameEnd);

  let parenDepth = 0;
  let endPos = -1;
  for (let i = idx; i < content.length; i++) {
    const ch = content[i];
    if (ch === '(') parenDepth++;
    else if (ch === ')') {
      parenDepth--;
      if (parenDepth === 0) {
        let j = i + 1;
        while (j < content.length && /\s/.test(content[j])) j++;
        if (content[j] === ';') {
          endPos = j + 1;
          break;
        }
      }
    }
  }
  if (endPos > idx) {
    addCalls.push({name, start: idx, end: endPos});
    pos = endPos;
  } else pos = idx + 1;
}

const byName = new Map();
for (const ac of addCalls) {
  if (!byName.has(ac.name)) byName.set(ac.name, []);
  byName.get(ac.name).push(ac);
}

console.log('Duplicate add() calls:');
for (const [name, calls] of byName) {
  if (calls.length > 1) {
    console.log(
      '  ' + name + ': ' + calls.length + ' times at positions ' + calls.map(c => c.start).join(', '),
    );
  }
}
