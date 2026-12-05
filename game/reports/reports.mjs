// Player reports (a web-port addition): a player reporting another player, or a bug. Kept in their
// own file next to the save (<save>-reports.json), reviewed by staff in the inspector.
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {FileWriter} from '../../server/files.mjs';

export const REPORT_KINDS = ['player', 'bug'];
export const REPORT_STATUS = ['open', 'resolved', 'dismissed'];
const TEXT_MAX = 1000,
  NOTE_MAX = 500,
  KEEP = 2000,
  PER_HOUR = 5;

export class Reports {
  constructor(file = null, {now = Date.now} = {}) {
    this.file = file;
    this.now = now;
    this.items = [];
    this.recent = new Map();
    this.writer = new FileWriter(file, () => JSON.stringify({version: 1, reports: this.items}), {
      label: 'reports',
    });
    if (file) {
      try {
        const d = JSON.parse(readFileSync(file, 'utf8'));
        if (Array.isArray(d?.reports)) this.items = d.reports;
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('Reports file not used:', error.message);
      }
    }
  }
  // {kind, target, text}: checked; by: {account, name}; where: {mapId, map, x, y}.
  add({kind, target = '', text}, by, where) {
    if (!REPORT_KINDS.includes(kind)) return {ok: false, message: 'Choose a player report or a bug report.'};
    if (typeof text !== 'string' || typeof target !== 'string')
      return {ok: false, message: 'Invalid report.'};
    // eslint-disable-next-line no-control-regex -- strips control characters from report text
    text = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
    target = target.trim();
    if (text.length < 5) return {ok: false, message: 'Please describe what happened (a few words at least).'};
    if (text.length > TEXT_MAX) return {ok: false, message: `Reports are ${TEXT_MAX} characters at most.`};
    if (kind === 'player' && !/^[A-Za-z][A-Za-z0-9 _]{1,14}$/.test(target))
      return {ok: false, message: 'Name the player you are reporting.'};
    if (kind === 'player' && target.toLowerCase() === String(by.name ?? '').toLowerCase())
      return {ok: false, message: 'You cannot report yourself.'};
    const now = this.now(),
      times = (this.recent.get(by.account) ?? []).filter(t => now - t < 3600000);
    if (times.length >= PER_HOUR)
      return {
        ok: false,
        message: 'You have sent several reports this hour. Please wait before sending more.',
      };
    times.push(now);
    this.recent.set(by.account, times);
    // Accounts with no report in the last hour are forgotten (the map grew with every reporter).
    if (this.recent.size > 500)
      for (const [account, list] of this.recent)
        if (list.every(t => now - t >= 3600000)) this.recent.delete(account);
    const report = {
      id: randomUUID(),
      at: now,
      kind,
      target: kind === 'player' ? target : '',
      text,
      by,
      where,
      status: 'open',
      note: '',
      handledBy: '',
      handledAt: 0,
    };
    this.items.unshift(report);
    this.trim();
    this.saveSoon();
    return {ok: true, report};
  }
  list() {
    return this.items;
  }
  open() {
    return this.items.filter(r => r.status === 'open').length;
  }
  update(id, {status, note}, staff) {
    const r = this.items.find(r => r.id === id);
    if (!r) return {ok: false, message: 'No such report.'};
    if (status !== undefined) {
      if (!REPORT_STATUS.includes(status)) return {ok: false, message: 'Invalid status.'};
      r.status = status;
    }
    if (note !== undefined) {
      if (typeof note !== 'string' || note.length > NOTE_MAX)
        return {ok: false, message: `Notes are ${NOTE_MAX} characters at most.`};
      r.note = note;
    }
    r.handledBy = staff;
    r.handledAt = this.now();
    this.saveSoon();
    return {ok: true, report: r};
  }
  // At most KEEP reports: handled ones (resolved, dismissed) go first, oldest first, so a flood of
  // new reports can't push out the ones staff haven't looked at yet.
  trim() {
    if (this.items.length <= KEEP) return;
    for (let i = this.items.length - 1; i >= 0 && this.items.length > KEEP; i--)
      if (this.items[i].status !== 'open') this.items.splice(i, 1);
    if (this.items.length > KEEP) this.items.length = KEEP;
  }
  saveSoon() {
    this.writer.soon();
  }
  flushSync() {
    this.writer.flushSync();
  }
}
