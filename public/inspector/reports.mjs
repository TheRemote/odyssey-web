// The inspector: reports (inspector.mjs wires the page).
import {$, api, h, q, toast} from '../inspector.mjs';
import {reportView} from './flags.mjs';
import {ui} from './state.mjs';

async function loadReports() {
  let d;
  try {
    d = await api('/api/inspector/reports' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  showOpenReports(d.open);
  if (ui.tab !== 'reports') return;
  const ago = t => {
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60
      ? `${s}s ago`
      : s < 3600
        ? `${Math.round(s / 60)}m ago`
        : s < 86400
          ? `${Math.round(s / 3600)}h ago`
          : new Date(t).toLocaleDateString();
  };
  const f = reportView.search.toLowerCase();
  const list = d.reports.filter(
    r =>
      (reportView.show === 'all' || r.status === reportView.show) &&
      (!f ||
        [r.text, r.target, r.by?.name, r.by?.account, r.where?.map].some(v =>
          String(v ?? '')
            .toLowerCase()
            .includes(f),
        )),
  );
  const card = r => {
    const status = h(
      'select',
      {},
      ...['open', 'resolved', 'dismissed'].map(v =>
        h('option', {value: v, selected: r.status === v}, v[0].toUpperCase() + v.slice(1)),
      ),
    );
    const note = h('textarea', {
      rows: 2,
      maxlength: 500,
      placeholder: 'Staff note (what was done)',
      value: r.note ?? '',
    });
    const save = h(
      'button',
      {
        onclick: async () => {
          try {
            await api('/api/inspector/reports', {id: r.id, status: status.value, note: note.value});
            toast('Report updated.');
            loadReports();
          } catch (e) {
            toast(e.message, true);
          }
        },
      },
      'Save',
    );
    const warp = r.where
      ? h(
          'button',
          {
            onclick: async () => {
              try {
                await api('/api/god', {text: `warp ${r.where.mapId} ${r.where.x} ${r.where.y}`});
                toast('Warped there.');
              } catch (e) {
                toast(`${e.message} (have the game open in another tab)`, true);
              }
            },
          },
          'Warp there',
        )
      : null;
    return h(
      'article',
      {class: `report ${r.status}`},
      h(
        'header',
        {},
        h('b', {}, r.kind === 'player' ? `Player report: ${r.target}` : 'Bug report'),
        h('span', {class: 'muted'}, ` · ${ago(r.at)} · from ${r.by?.name ?? '?'} (${r.by?.account ?? '?'})`),
        h('span', {class: `report-status ${r.status}`}, r.status),
      ),
      h('p', {class: 'report-text'}, r.text),
      h(
        'p',
        {class: 'muted'},
        r.where
          ? `Where: ${r.where.map || `map ${r.where.mapId}`} (${r.where.mapId}: ${r.where.x}, ${r.where.y})`
          : '',
        r.handledBy ? ` · last changed by ${r.handledBy} ${ago(r.handledAt)}` : '',
      ),
      h('div', {class: 'button-row'}, status, note, save, warp),
    );
  };
  const filterRow = h(
    'div',
    {class: 'button-row'},
    ...[
      ['open', 'Open'],
      ['resolved', 'Resolved'],
      ['dismissed', 'Dismissed'],
      ['all', 'All'],
    ].map(([v, l]) =>
      h(
        'button',
        {
          'aria-pressed': String(reportView.show === v),
          onclick: () => {
            reportView.show = v;
            loadReports();
          },
        },
        l,
      ),
    ),
    h('input', {
      type: 'search',
      placeholder: 'Search reports',
      value: reportView.search,
      oninput: e => {
        reportView.search = e.target.value;
        clearTimeout(reportView.t);
        reportView.t = setTimeout(loadReports, 250);
      },
    }),
  );
  $('editor').replaceChildren(
    h('h2', {}, `Reports (${d.open} open)`),
    filterRow,
    ...(list.length ? list.map(card) : [h('p', {class: 'muted'}, 'No reports here.')]),
  );
}

function showOpenReports(n) {
  const b = $('reports-tab');
  if (b) b.textContent = n ? `Reports (${n})` : 'Reports';
}

export {loadReports, showOpenReports};
