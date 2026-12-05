// Players' settings kept on the server (/api/prefs: options, keys, the explored map), one file
// per character in <save>-prefs/ (a change rewrites only that character's file, on the thread
// pool). An older single <save>-prefs.json is split into those files once and kept as
// <save>-prefs.json.migrated.
import {readFileSync, readdirSync, existsSync, renameSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {FileWriter, writeAtomicSync} from './files.mjs';

export class PlayerPrefs {
  constructor(saveFile, {max}) {
    this.max = max;
    this.items = new Map();
    this.writers = new Map();
    this.dir = saveFile ? saveFile.replace(/\.json$/, '-prefs') : null;
    if (!this.dir) return;
    const valid = v => typeof v?.data === 'string' && v.data.length <= max;
    try {
      for (const name of readdirSync(this.dir))
        if (name.endsWith('.json')) {
          try {
            const v = JSON.parse(readFileSync(path.join(this.dir, name), 'utf8'));
            if (typeof v?.key === 'string' && valid(v))
              this.items.set(v.key, {data: v.data, at: Number(v.at) || 0});
          } catch (error) {
            console.error(`Settings file ${name} not used:`, error.message);
          }
        }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const old = saveFile.replace(/\.json$/, '-prefs.json');
    if (existsSync(old)) {
      try {
        const d = JSON.parse(readFileSync(old, 'utf8'));
        for (const [key, v] of Object.entries(d?.prefs ?? {}))
          if (valid(v) && !this.items.has(key)) {
            this.items.set(key, {data: v.data, at: Number(v.at) || 0});
            writeAtomicSync(this.fileFor(key), this.text(key));
          }
        renameSync(old, `${old}.migrated`);
      } catch (error) {
        console.error('Settings file not used:', error.message);
      }
    }
  }
  keyOf(session) {
    return `${session.accountUsername}:${session.name ?? ''}`;
  }
  fileFor(key) {
    return path.join(this.dir, `${createHash('sha256').update(key).digest('hex').slice(0, 40)}.json`);
  }
  text(key) {
    const v = this.items.get(key);
    return JSON.stringify({key, data: v.data, at: v.at});
  }
  get(session) {
    return this.items.get(this.keyOf(session)) ?? null;
  }
  set(session, data) {
    const key = this.keyOf(session);
    this.items.set(key, {data, at: Date.now()});
    if (!this.dir) return;
    let writer = this.writers.get(key);
    if (!writer) {
      writer = new FileWriter(this.fileFor(key), () => this.text(key), {delay: 2000, label: 'settings'});
      this.writers.set(key, writer);
    }
    writer.soon();
  }
  flushSync() {
    for (const w of this.writers.values())
      try {
        w.flushSync();
      } catch (error) {
        console.error('Could not save settings:', error.message);
      }
  }
}
