// The inspector: dashboard (inspector.mjs wires the page).
import {$, api, h, q, toast} from '../inspector.mjs';
import {renderWorldOptions} from './world-options.mjs';
import {showOpenReports} from './reports.mjs';
import {ui} from './state.mjs';
import {worldView} from './flags.mjs';

async function loadDashboard() {
  let d;
  try {
    d = await api('/api/inspector/dashboard' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  showOpenReports(d.openReports ?? 0);
  if (ui.tab !== 'dashboard') return;
  const ago = t => {
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
  };
  const table = (head, rows) =>
    rows.length
      ? h(
          'table',
          {class: 'dash'},
          h('tr', {}, ...head.map(x => h('th', {}, x))),
          ...rows.map(r => h('tr', {}, ...r.map(c => h('td', {}, c)))),
        )
      : h('p', {class: 'muted'}, 'None.');
  const warp = name =>
    h(
      'button',
      {
        onclick: async () => {
          try {
            await api('/api/god', {text: `warpme ${name}`});
            toast(`Warped to ${name}.`);
          } catch (e) {
            toast(`${e.message} (have the game open in another tab)`, true);
          }
        },
      },
      'Warp to',
    );
  $('editor').replaceChildren(
    h('h2', {}, 'Dashboard'),
    h(
      'div',
      {class: 'button-row'},
      h(
        'button',
        {
          onclick: async () => {
            try {
              const r = await api('/api/inspector/backup', {});
              toast(r.message);
              loadDashboard();
            } catch (e) {
              toast(e.message, true);
            }
          },
        },
        'Back up now',
      ),
      h(
        'span',
        {class: 'muted'},
        d.backups.length ? `Latest backups: ${d.backups.join(', ')}` : 'No backups yet.',
      ),
    ),
    h('h3', {}, `Online (${d.online.length})`),
    table(
      ['Name', 'Account', 'Level', 'Access', 'Where', 'Health', ''],
      d.online.map(p => [
        p.name ?? '(unnamed)',
        p.account,
        String(p.level),
        p.access ? String(p.access) : '',
        `${p.mapName} (${p.map}: ${p.x}, ${p.y})`,
        p.dead ? 'dead' : `${p.hp}/${p.maxHp}`,
        p.name ? warp(p.name) : '',
      ]),
    ),
    // Server performance (game/live/perf.mjs): freezes of the game loop and slow work, newest
    // first, and per kind of work how often and how slow (since the server started).
    ...(d.perf
      ? [
          h('h3', {}, 'Server performance'),
          h(
            'p',
            {class: 'muted'},
            'A stall is a moment the whole game froze (over 100 ms); slow work took over 40 ms. Players notice freezes over about 250 ms.',
          ),
          h('h4', {}, 'Recent stalls and slow work'),
          table(
            ['When', 'Kind', 'Time', 'What was running'],
            d.perf.recent
              .slice(0, 25)
              .map(r => [ago(r.at), r.kind === 'stall' ? 'Stall' : 'Slow', `${r.ms} ms`, r.label]),
          ),
          h('h4', {}, 'Slowest kinds of work'),
          table(
            ['What', 'Times', 'Average', 'Worst'],
            d.perf.worst.slice(0, 15).map(w => [w.label, String(w.count), `${w.avg} ms`, `${w.max} ms`]),
          ),
        ]
      : []),
    h('h3', {}, 'Script errors'),
    table(
      ['When', 'Script', 'Player', 'Error'],
      d.errors.map(e => [ago(e.at), e.script, e.player ?? '', e.message]),
    ),
    h('h3', {}, 'Deaths'),
    table(
      ['When', 'Player', 'Level', 'Killed by', 'Where'],
      d.deaths.map(e => [ago(e.at), e.player, String(e.level ?? ''), e.cause, `${e.map} (${e.x}, ${e.y})`]),
    ),
    h('h3', {}, 'Valuable items (worth 5,000+)'),
    table(
      ['When', 'Player', 'Item', 'Worth', 'What', 'Where'],
      d.items.map(e => [ago(e.at), e.player, e.item, e.worth.toLocaleString(), e.what, e.map]),
    ),
  );
}

async function openWorldOptions() {
  try {
    worldView.data = await api('/api/inspector/world' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  worldView.draft = structuredClone(worldView.data.options);
  worldView.dirty = false;
  worldView.errors = {};
  renderWorldOptions();
}

export {loadDashboard, openWorldOptions};
