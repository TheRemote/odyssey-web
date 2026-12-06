// Sending mail (account recovery) through the system's sendmail (Postfix, msmtp…): the message
// goes to `sendmail -t -i` on its standard input. Without a sendmail program nothing is sent
// and false comes back (the caller logs it; the player sees the same reply either way).
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';

const SENDMAIL =
  process.env.SENDMAIL || ['/usr/sbin/sendmail', '/usr/lib/sendmail'].find(p => existsSync(p)) || null;
const FROM = process.env.MAIL_FROM || 'The Odyssey Online Classic II <no-reply@odysseyclassic.com>';
// Header values: no line breaks (no header injection).
const clean = v =>
  String(v)
    .replace(/[\r\n]+/g, ' ')
    .trim();

export function sendMail({to, subject, text}, {timeout = 15000} = {}) {
  if (!SENDMAIL) return Promise.resolve(false);
  return new Promise(resolve => {
    let done = false;
    const finish = ok => {
      if (!done) {
        done = true;
        resolve(ok);
      }
    };
    const child = spawn(SENDMAIL, ['-t', '-i'], {stdio: ['pipe', 'ignore', 'ignore']});
    const timer = setTimeout(() => {
      child.kill();
      finish(false);
    }, timeout);
    timer.unref?.();
    child.on('error', () => finish(false));
    child.on('close', code => {
      clearTimeout(timer);
      finish(code === 0);
    });
    child.stdin.end(
      [
        `From: ${clean(FROM)}`,
        `To: ${clean(to)}`,
        `Subject: ${clean(subject)}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        '',
        String(text).replace(/\r?\n/g, '\n'),
        '',
      ].join('\n'),
    );
  });
}
