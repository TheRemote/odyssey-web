// Files the server keeps beside the save (players' settings, reports, quest guides). Each is
// written whole and atomically (a temporary file renamed over it), on the thread pool rather
// than the game's thread, a short while after a change so a burst of changes is one write; the
// newest text always wins. flushSync() writes what is pending at once (shutdown).
import {
  promises as fsp,
  openSync,
  writeFileSync,
  fsyncSync,
  closeSync,
  renameSync,
  unlinkSync,
  mkdirSync,
} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const tempFor = file => path.join(path.dirname(file), `.${path.basename(file)}-${randomUUID()}.tmp`);

export function writeAtomicSync(file, text) {
  mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  const tmp = tempFor(file);
  let fd;
  try {
    fd = openSync(tmp, 'wx', 0o600);
    writeFileSync(fd, text);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, file);
  } catch (error) {
    if (fd !== undefined) closeSync(fd);
    try {
      unlinkSync(tmp);
    } catch {}
    throw error;
  }
}

// Writes the text to a temporary file beside `file` (on the thread pool); returns its name.
async function writeTemp(file, text) {
  await fsp.mkdir(path.dirname(file), {recursive: true, mode: 0o700});
  const tmp = tempFor(file);
  let handle;
  try {
    handle = await fsp.open(tmp, 'wx', 0o600);
    await handle.writeFile(text);
    await handle.sync();
    await handle.close();
    handle = null;
    return tmp;
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fsp.unlink(tmp).catch(() => {});
    throw error;
  }
}

export class FileWriter {
  // make(): the file's text now. delay: ms to wait after a change.
  constructor(file, make, {delay = 1000, label = path.basename(file ?? '')} = {}) {
    Object.assign(this, {file, make, delay, label, timer: null, changed: 0, written: 0, running: false});
  }
  soon() {
    if (!this.file) return;
    this.changed++;
    if (!this.timer && !this.running) {
      this.timer = setTimeout(() => this.run(), this.delay);
      this.timer.unref?.();
    }
  }
  async run() {
    this.timer = null;
    this.running = true;
    const upTo = this.changed;
    let failed = false;
    try {
      const tmp = await writeTemp(this.file, this.make());
      // A newer text was written meanwhile (flushSync): this one is dropped, not renamed over it.
      if (this.written >= upTo) await fsp.unlink(tmp).catch(() => {});
      else {
        renameSync(tmp, this.file);
        this.written = upTo;
      }
    } catch (error) {
      failed = true;
      console.error(`Could not save ${this.label}:`, error.message);
    } finally {
      this.running = false;
    }
    // Changed again while writing (or the write failed): another write, later.
    if (this.changed > this.written && !this.timer) {
      this.timer = setTimeout(() => this.run(), failed ? this.delay * 10 : this.delay);
      this.timer.unref?.();
    }
  }
  flushSync() {
    if (!this.file || this.changed <= this.written) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const upTo = this.changed;
    writeAtomicSync(this.file, this.make());
    this.written = upTo;
  }
}
