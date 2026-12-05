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
  writeSync,
  ftruncateSync,
} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_RECORDS = 10000; // saved sessions (and accounts: game/accounts/accounts.mjs)
const MAX_BYTES = 128 * 1024 * 1024; // the base file
const MAX_JOURNAL_BYTES = 256 * 1024 * 1024; // the journal (compaction keeps it far smaller)
const COMPACT_MIN = 512 * 1024; // the journal is folded into the base past this, or the base's size

// The player save: a base file (the whole state at one moment) and a journal beside it
// (`<file>.journal`) of the changes since, one JSON line per committed change:
//   {"s":{sessionId: session | null}, "a":{account: record | null}, "t":{tokens}, "m":{metadata}}
// (s/a: only what changed, null for removed; t/m: present only when changed, replacing).
// A commit appends one small line (synchronously: an action is answered only once it is on
// disk, and a failed write rolls the action back) instead of rewriting every player.
// When the journal outgrows the base it is folded in: the base is rewritten, then a new
// journal started. Both carry a generation number; a journal is replayed only onto the base
// of its own generation, so a crash between the two writes can never replay older changes
// over a newer base. A last line cut short by a crash is ignored; any other bad line refuses
// the load (the files are left as they are).
export class SessionStore {
  constructor(file = null) {
    this.file = file;
    this.journalFile = file ? `${file}.journal` : null;
    this.metadata = {};
    this.gen = 0;
    this.journalBytes = 0;
    this.journalReady = false;
    this.baseBytes = 0;
    this.broken = false;
    this.records = 0;
  }
  // The save as one payload (base with the journal applied); null if there is none.
  // Also for tests and tools that read a save while the server runs.
  static read(file) {
    let text;
    try {
      if (statSync(file).size > MAX_BYTES) throw new Error('Save exceeds size limit.');
      text = readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('Invalid save JSON; original file preserved.');
    }
    if (payload?.version !== 1 || !Array.isArray(payload.sessions) || payload.sessions.length > MAX_RECORDS)
      throw new Error('Invalid or incompatible save format.');
    const gen = Object.hasOwn(payload, 'journalGen') ? payload.journalGen : 0;
    if (!Number.isSafeInteger(gen) || gen < 0) throw new Error('Invalid or incompatible save format.');
    const journal = SessionStore.readJournal(`${file}.journal`, gen);
    const info = {
      gen,
      baseBytes: Buffer.byteLength(text),
      journalBytes: journal.bytes,
      journalReady: journal.matches,
      records: journal.records.length,
    };
    if (!journal.records.length) return {payload, info};
    // Replay. Sessions keep their order; new ones go last.
    const sessions = new Map();
    for (const entry of payload.sessions) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error('Invalid saved session.');
      sessions.set(entry[0], entry[1]);
    }
    const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
    let metadata = Object.hasOwn(payload, 'metadata') ? payload.metadata : {};
    for (const r of journal.records) {
      if (!record(r)) throw new Error('Invalid save journal.');
      if (r.s !== undefined) {
        if (!record(r.s)) throw new Error('Invalid save journal.');
        for (const [id, s] of Object.entries(r.s))
          if (s === null) sessions.delete(id);
          else sessions.set(id, s);
      }
      if (r.m !== undefined) {
        if (!record(r.m) || Object.hasOwn(r.m, 'accounts')) throw new Error('Invalid save journal.');
        metadata = {
          ...r.m,
          ...(record(metadata) && Object.hasOwn(metadata, 'accounts') ? {accounts: metadata.accounts} : {}),
        };
      }
      if (r.a !== undefined || r.t !== undefined) {
        if (!record(metadata)) throw new Error('Invalid save metadata.');
        const accounts = record(metadata.accounts) ? metadata.accounts : {accounts: {}, sessions: {}};
        const list = record(accounts.accounts) ? {...accounts.accounts} : {};
        if (r.a !== undefined) {
          if (!record(r.a)) throw new Error('Invalid save journal.');
          for (const [k, a] of Object.entries(r.a))
            if (a === null) delete list[k];
            else list[k] = a;
        }
        let tokens = accounts.sessions;
        if (r.t !== undefined) {
          if (!record(r.t)) throw new Error('Invalid save journal.');
          tokens = r.t;
        }
        metadata = {...metadata, accounts: {...accounts, accounts: list, sessions: tokens}};
      }
    }
    if (sessions.size > MAX_RECORDS) throw new Error('Save exceeds size limit.');
    const merged = {...payload, sessions: [...sessions]};
    if (Object.keys(metadata).length || Object.hasOwn(payload, 'metadata')) merged.metadata = metadata;
    return {payload: merged, info};
  }
  // The journal's change records, if it belongs to generation `gen`.
  static readJournal(file, gen) {
    let text;
    try {
      if (statSync(file).size > MAX_JOURNAL_BYTES) throw new Error('Save journal exceeds size limit.');
      text = readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return {records: [], bytes: 0, matches: false};
      throw error;
    }
    const lines = text.split('\n');
    let header;
    try {
      header = JSON.parse(lines[0]);
    } catch {
      header = null;
    }
    // A journal of another generation (the base was rewritten after it) is stale: ignored.
    if (header?.journal !== 1 || header.gen !== gen) return {records: [], bytes: 0, matches: false};
    const records = [];
    let bytes = Buffer.byteLength(lines[0]) + 1;
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i],
        last = i === lines.length - 1;
      if (last && line === '') break;
      // A final line without its newline was cut short by a crash while being written (a change
      // is acknowledged only once its whole line is written): dropped, and the next write starts
      // where it began.
      if (last) break;
      try {
        records.push(JSON.parse(line));
      } catch {
        throw new Error('Invalid save journal; original files preserved.');
      }
      bytes += Buffer.byteLength(line) + 1;
    }
    return {records, bytes, matches: true};
  }
  load(validate = () => true) {
    if (!this.file) return new Map();
    const read = SessionStore.read(this.file);
    if (!read) {
      this.gen = 0;
      this.journalReady = false;
      return new Map();
    }
    const {payload, info} = read;
    const sessions = new Map();
    // Metadata first: validators may depend on it (e.g. the world-merge marker).
    this.metadata = Object.hasOwn(payload, 'metadata') ? payload.metadata : {};
    for (const entry of payload.sessions) {
      if (
        !Array.isArray(entry) ||
        entry.length !== 2 ||
        !ID.test(entry[0]) ||
        sessions.has(entry[0]) ||
        !entry[1] ||
        !validate(entry[1])
      )
        throw new Error('Invalid saved session.');
      sessions.set(entry[0], entry[1]);
    }
    this.metadata = Object.hasOwn(payload, 'metadata') ? payload.metadata : {};
    if (!this.metadata || typeof this.metadata !== 'object' || Array.isArray(this.metadata))
      throw new Error('Invalid save metadata.');
    Object.assign(this, {
      gen: info.gen,
      baseBytes: info.baseBytes,
      journalBytes: info.journalBytes,
      journalReady: info.journalReady,
      records: info.records,
    });
    return sessions;
  }
  // The whole save (folds the journal in).
  save(sessions, metadata = this.metadata) {
    if (!this.file) return;
    if (sessions.size > MAX_RECORDS) throw new Error('Save exceeds size limit.');
    this.saveText(
      [...sessions].map(([id, s]) => [id, JSON.stringify(s)]),
      Object.keys(metadata).length ? JSON.stringify(metadata) : '{}',
      structuredClone(metadata),
    );
  }
  // The whole save from text already made: [[id, session JSON], ...] and the metadata's JSON.
  // metadata: the object kept as this.metadata.
  saveText(entries, metadataJson, metadata) {
    if (!this.file) return;
    if (entries.length > MAX_RECORDS) throw new Error('Save exceeds size limit.');
    const gen = this.gen + 1;
    const data = `{"version":1,"journalGen":${gen},"sessions":[${entries.map(([id, json]) => `[${JSON.stringify(id)},${json}]`).join(',')}]${metadataJson && metadataJson !== '{}' ? `,"metadata":${metadataJson}` : ''}}\n`;
    if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('Save exceeds size limit.');
    this.replace(this.file, data, true);
    this.gen = gen;
    this.baseBytes = Buffer.byteLength(data);
    this.metadata = metadata;
    // A fresh journal for the new base (if this fails, the base alone is complete: the old
    // journal is of the previous generation and is ignored).
    this.journalReady = false;
    this.journalBytes = 0;
    this.broken = false;
    this.records = 0;
    try {
      this.startJournal();
    } catch (error) {
      console.error('Could not start the save journal:', error.message);
    }
  }
  // Whether the next change should be a whole save (the journal has grown past the base, or a
  // failed append may have left part of a line).
  wantsCompaction() {
    return (
      !!this.file &&
      (this.broken || !this.baseBytes || this.journalBytes > Math.max(COMPACT_MIN, this.baseBytes))
    );
  }
  // One committed change (a JSON object's text, see above). Throws if it isn't written.
  append(recordText) {
    if (!this.file) return;
    if (!this.journalReady) this.startJournal();
    const line = Buffer.from(recordText + '\n');
    let fd;
    try {
      fd = openSync(this.journalFile, 'r+');
      if (!this.trimmed) {
        ftruncateSync(fd, this.journalBytes);
        this.trimmed = true;
      } // a cut-short line left by a crash
      let done = 0;
      while (done < line.length)
        done += writeSync(fd, line, done, line.length - done, this.journalBytes + done);
      const now = Date.now();
      if (now - (this.flushedAt ?? 0) >= 1000) {
        fsyncSync(fd);
        this.flushedAt = now;
      }
      closeSync(fd);
      fd = undefined;
      this.journalBytes += line.length;
      this.records++;
    } catch (error) {
      // Cut back whatever part of the line got written; if even that fails, the next change
      // rewrites the whole save instead.
      if (fd !== undefined) {
        try {
          ftruncateSync(fd, this.journalBytes);
        } catch {
          this.broken = true;
        }
        try {
          closeSync(fd);
        } catch {}
      }
      throw error;
    }
  }
  startJournal() {
    const header = `${JSON.stringify({journal: 1, gen: this.gen})}\n`;
    this.replace(this.journalFile, header, true);
    this.journalBytes = Buffer.byteLength(header);
    this.journalReady = true;
    this.trimmed = true;
  }
  // Atomic replace: a temporary file renamed over the target.
  replace(file, data, flush) {
    const dir = path.dirname(file);
    mkdirSync(dir, {recursive: true, mode: 0o700});
    const temporary = path.join(dir, `.sessions-${randomUUID()}.tmp`);
    let fd;
    try {
      fd = openSync(temporary, 'wx', 0o600);
      writeFileSync(fd, data);
      if (flush) fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(temporary, file);
      if (flush) {
        const directory = openSync(dir, 'r');
        try {
          fsyncSync(directory);
        } finally {
          closeSync(directory);
        }
      }
    } catch (error) {
      if (fd !== undefined) closeSync(fd);
      try {
        unlinkSync(temporary);
      } catch {}
      throw error;
    }
  }
}
