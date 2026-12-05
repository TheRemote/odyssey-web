// The player save on disk is a base file and a journal beside it (game/accounts/sessions.mjs).
import {renameSync, mkdirSync, rmSync, existsSync, readFileSync} from 'node:fs';
import {SessionStore} from '../../game/accounts/sessions.mjs';
// Make every save write fail (base and journal replaced by directories); returns restore().
export function breakSave(file) {
  const files = [file, `${file}.journal`],
    moved = [];
  for (const f of files) {
    if (existsSync(f)) {
      renameSync(f, `${f}.held`);
      moved.push(f);
    }
    mkdirSync(f);
  }
  return () => {
    for (const f of files) {
      rmSync(f, {recursive: true, force: true});
      if (moved.includes(f)) renameSync(`${f}.held`, f);
    }
  };
}
// The save as one payload (journal applied), as the server would load it.
export const readSave = file => SessionStore.read(file)?.payload ?? null;
// Everything on disk (base and journal text), for "never saved" checks.
export const savedText = file =>
  [file, `${file}.journal`]
    .map(f => {
      try {
        return readFileSync(f, 'utf8');
      } catch {
        return '';
      }
    })
    .join('\n');
