// World persistence: saves shared ground, doors, world state, guilds, monsters.
// Uses the same atomic rename pattern as SessionStore.
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  openSync,
  closeSync,
  fsyncSync,
  renameSync,
  unlinkSync,
  statSync,
} from 'node:fs';

const MAX_BYTES = 64 * 1024 * 1024;

export class WorldStore {
  constructor(file = null) {
    this.file = file;
  }
  load() {
    if (!this.file) return {ground: {}, doors: {}, world: {}, guilds: {}, monsters: {}};
    let text;
    try {
      if (statSync(this.file).size > MAX_BYTES) throw new Error('World save exceeds size limit.');
      text = readFileSync(this.file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return {ground: {}, doors: {}, world: {}, guilds: {}, monsters: {}};
      throw e;
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('Invalid world save JSON; original file preserved.');
    }
    if (payload?.version !== 1) throw new Error('Invalid or incompatible world save format.');
    return {
      ground: payload.ground ?? {},
      doors: payload.doors ?? {},
      world: payload.world ?? {},
      guilds: payload.guilds ?? {},
      monsters: payload.monsters ?? {},
      ...(Number.isInteger(payload.day) ? {day: payload.day} : {}),
      ...(typeof payload.motd === 'string' ? {motd: payload.motd} : {}),
      ...(payload.scriptFlags && typeof payload.scriptFlags === 'object'
        ? {scriptFlags: payload.scriptFlags}
        : {}),
      ...(payload.scriptIni && typeof payload.scriptIni === 'object' ? {scriptIni: payload.scriptIni} : {}),
    };
  }
  save(data) {
    if (!this.file) return;
    const payload = {version: 1, ...data};
    const text = JSON.stringify(payload) + '\n';
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('World save exceeds size limit.');
    const dir = path.dirname(this.file);
    mkdirSync(dir, {recursive: true, mode: 0o700});
    const temporary = path.join(dir, `.world-${randomUUID()}.tmp`);
    let fd;
    try {
      fd = openSync(temporary, 'wx', 0o600);
      writeFileSync(fd, text);
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(temporary, this.file);
      const directory = openSync(dir, 'r');
      try {
        fsyncSync(directory);
      } finally {
        closeSync(directory);
      }
    } catch (e) {
      if (fd !== undefined) closeSync(fd);
      try {
        unlinkSync(temporary);
      } catch {}
      throw e;
    }
  }
}
