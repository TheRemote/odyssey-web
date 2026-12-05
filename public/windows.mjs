// Window contents for the frmMain overlay panels (picBuy, picSellObject, picBank,
// picRepair, frmGuild, player list, character stats). All data is server-owned;
// these functions only render snapshots and forward intents.
import {drawObject, describeItem, durabilityPercent, nextLevelXp} from './hud.mjs';

// The original asked "Are you sure…?" before destructive actions; the first
// click arms the button, the second does it.
function confirmButton(label, question, run, busy) {
  const b = h(
    'button',
    {
      type: 'button',
      class: 'danger',
      disabled: busy,
      onclick: () => {
        if (b.dataset.armed) {
          run();
          return;
        }
        b.dataset.armed = '1';
        b.textContent = question;
      },
    },
    label,
  );
  return b;
}
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    // Styles through the element's style object: the page's policy refuses style attributes.
    else if (k === 'style' && typeof v === 'string') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
function icon(objects, sprite) {
  const c = h('canvas', {width: 32, height: 32, 'aria-hidden': 'true'});
  drawObject(c.getContext('2d'), objects, sprite, 0, 0);
  return c;
}
const empty = text => h('p', {class: 'empty'}, text);
const npcTalk = text => h('p', {class: 'npc-talk'}, text);

export function renderStats(root, {current, config}) {
  const c = current?.character,
    s = current?.state,
    id = current?.identity;
  root.querySelector('#traveler-name').textContent = id?.name
    ? `${id.name}${c ? ` — ${c.className}` : ''}`
    : 'Unnamed traveler';
  const grid = root.querySelector('#stat-grid');
  const rows = c
    ? [
        ['Level', c.level],
        ['Experience', `${c.experience} / ${nextLevelXp(c.level)}`],
        ['Health', `${s.hp} / ${s.maxHp}`],
        ['Energy', `${s.energy ?? 0} / ${s.maxEnergy ?? 0}`],
        ['Mana', `${s.mana ?? 0} / ${s.maxMana ?? 0}`],
        ['Attack', c.stats.physicalAttack],
        ['Defense', c.stats.totalDefense],
        ['Magic defense', c.stats.magicDefense],
        [
          'Guild',
          current.guild?.guild ? `${current.guild.guild.name} (${current.guild.guild.rankName})` : 'None',
        ],
        ['Location', `${current.zone?.name || current.map?.name || '—'} (map ${s.mapId}: ${s.x}, ${s.y})`],
      ]
    : [['Class', 'Not chosen']];
  grid.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))]));
}

// How many of an object the player carries (money and ammunition by amount).
// The money object (World.ObjMoney, Gold Coins): set from the catalog. Object type 6 is any
// stackable good (gems, ore, stings…), not only money.
export let MONEY = 6;
export function setMoney(id) {
  if (Number.isInteger(id) && id > 0) MONEY = id;
}
function carried(current, catalog, id) {
  const stack = [6, 11].includes(catalog.get(id)?.type);
  return (current?.inventory?.items ?? [])
    .filter(i => i.objectId === id && !i.equipped)
    .reduce((n, i) => n + (stack ? (i.value ?? i.quantity ?? 0) : 1), 0);
}
export function renderTrade(root, {current, catalog, objects, act, busy, sources}) {
  const shop = current?.shop;
  if (!shop) {
    root.replaceChildren(empty('There is not a store here!'));
    return;
  }
  const level = current.inventory?.level ?? 1;
  const offers = shop.offers.map(offer => {
    const give = catalog.get(offer.giveObjectId),
      required = give?.levelRequired ?? 0;
    const reason = offer.unsupportedReason || (required > level ? `Requires level ${required}.` : '');
    return h(
      'li',
      {
        class: 'offer',
        title: describeItem(
          {
            objectId: offer.giveObjectId,
            value: give?.type === 6 || give?.type === 11 ? offer.giveQuantity : (give?.data?.[0] ?? 0) * 10,
            durability: null,
          },
          give,
        ),
      },
      icon(objects, give?.sprite),
      h(
        'div',
        {class: 'grow'},
        h('div', {}, `${offer.giveQuantity > 1 ? offer.giveQuantity + ' × ' : ''}${offer.giveName}`),
        h(
          'div',
          {class: 'price'},
          `for ${offer.takeQuantity > 1 ? offer.takeQuantity + ' × ' : ''}${offer.takeName}`,
        ),
        // A swap: what you carry of the object it wants, and where to get more.
        ...(() => {
          const pay = catalog.get(offer.takeObjectId),
            gold = offer.takeObjectId === MONEY,
            have = carried(current, catalog, offer.takeObjectId),
            enough = have >= offer.takeQuantity;
          if (gold) return [];
          const where = !enough ? sources?.(offer.takeObjectId) : null;
          return [
            h('div', {class: enough ? 'have ok' : 'have short'}, `You have ${have}`),
            where?.sources?.length
              ? h(
                  'div',
                  {class: 'where'},
                  `Find it: ${where.sources
                    .slice(0, 2)
                    .map(x => x.text)
                    .join('; ')}`,
                )
              : null,
          ];
        })(),
      ),
      h(
        'button',
        {
          type: 'button',
          disabled: busy || !offer.supported || required > level,
          onclick: () => act('/api/trade', {offerIndex: offer.index}),
          dataset: {tradeOffer: offer.index},
        },
        offer.takeObjectId === MONEY ? 'Buy' : 'Trade',
      ),
      reason ? h('div', {class: 'why'}, reason) : null,
    );
  });
  // The NPC's name, greeting and Talk button are in the window's NPC bar (app.mjs renderNpcBar).
  root.replaceChildren(
    offers.length ? h('ul', {class: 'list'}, offers) : empty(`${shop.npc.name} has nothing for sale.`),
  );
}

// Client GetSellPrice / DisplaySell (modOdyssey.bas) mirrored for display only.
export function sellPrice(item, object) {
  if (!item || !object || !(object.sellPrice > 0)) return 0;
  if ([1, 2, 3, 4, 8].includes(object.type)) {
    const max = ([1, 2, 3, 4].includes(object.type) ? object.data[0] : object.data[1]) * 10;
    return max > 0 ? Math.round((item.value / max) * object.sellPrice) : 0;
  }
  return object.sellPrice;
}
export function renderSell(root, {current, catalog, objects, selected, act, busy}) {
  const shop = current?.shop,
    name = current?.identity?.name ?? 'traveler';
  if (!shop || !(shop.npc.flags & 4)) {
    root.replaceChildren(empty('You cannot sell items here!'));
    return;
  }
  const item = selected && selected <= 20 ? current.inventory.items.find(i => i.slot === selected) : null;
  const object = item && catalog.get(item.objectId);
  const head = h('h3', {}, shop.npc.name);
  if (selected > 20) {
    root.replaceChildren(head, npcTalk(`Hail, ${name}!  You must unequip an item before you can sell it.`));
    return;
  }
  if (!item) {
    root.replaceChildren(
      head,
      npcTalk(`Hail, ${name}!  Please select the object you would like to sell.`),
      h('p', {class: 'fine'}, 'Click an item in your inventory.'),
    );
    return;
  }
  if (item.equipped) {
    root.replaceChildren(head, npcTalk(`Hail, ${name}!  You must unequip an item before you can sell it.`));
    return;
  }
  const price = sellPrice(item, object),
    stack = [6, 11].includes(object.type);
  if (!(price > 0)) {
    root.replaceChildren(
      head,
      npcTalk(`Hail, ${name}!  I am afraid I have no interest in buying your ${object.name}.`),
    );
    return;
  }
  const talk =
    `Hail, ${name}!  I will pay you ${price} gold coins for your ${object.name}.` +
    (stack && item.value > 1
      ? `\n\nI will also buy all ${item.value} of your ${object.name}s for ${price * item.value} gold coins.`
      : '');
  root.replaceChildren(
    head,
    npcTalk(talk),
    h(
      'div',
      {class: 'list'},
      h(
        'li',
        {},
        icon(objects, object.sprite),
        h('span', {class: 'grow'}, describeItem(item, object).split('\n')[0]),
        h('span', {class: 'gold'}, `${price} gold`),
      ),
    ),
    h(
      'div',
      {class: 'button-row'},
      h(
        'button',
        {
          type: 'button',
          class: 'primary',
          disabled: busy,
          onclick: () => act('/api/sell', {slot: item.slot, mode: 'one'}),
        },
        'Sell one',
      ),
      stack && item.value > 1
        ? h(
            'button',
            {type: 'button', disabled: busy, onclick: () => act('/api/sell', {slot: item.slot, mode: 'all'})},
            `Sell all (${price * item.value} gold)`,
          )
        : null,
    ),
  );
}

// The bank's search and sort, kept while the window re-renders (the search box is one element,
// so typing is never interrupted).
const bankView = {search: '', sort: 'slot'};
let refresh = null,
  prefs = null,
  togglePin = null;
export function bankOptions(o) {
  ({refresh, prefs, togglePin} = o);
}
let bankSearch = null;
function searchBox() {
  bankSearch ??= h('input', {
    type: 'search',
    placeholder: 'Search stored items',
    oninput: e => {
      bankView.search = e.target.value;
      refresh?.();
    },
  });
  if (bankSearch.value !== bankView.search) bankSearch.value = bankView.search;
  return bankSearch;
}
export function renderBank(root, {current, catalog, objects, act, busy}) {
  const bank = current?.bank;
  if (!bank) {
    root.replaceChildren(empty('This is not a bank!'));
    return;
  }
  const amount = h('input', {
    type: 'number',
    min: 1,
    step: 1,
    value: root.querySelector('input')?.value || '100',
    'aria-label': 'Gold amount',
  });
  const gold = action => {
    const n = Number(amount.value);
    if (Number.isInteger(n) && n > 0) act('/api/bank', {action, amount: n});
  };
  // Search, sort and favourites (bankView: kept by the browser, prefs.bankPins: starred objects
  // shown first). Drag a stored item onto another to swap their places (the vault keeps its order).
  const view = bankView,
    pins = new Set(prefs?.bankPins ?? []),
    q = view.search.trim().toLowerCase();
  const worth = item => {
    const o = catalog.get(item.objectId);
    return item.objectId === MONEY
      ? item.quantity
      : [6, 11].includes(o?.type)
        ? o.sellPrice > 0
          ? o.sellPrice * item.quantity
          : 0
        : sellPrice(item, o);
  };
  const order =
    {
      slot: (a, b) => a.slot - b.slot,
      name: (a, b) =>
        (catalog.get(a.objectId)?.name ?? '').localeCompare(catalog.get(b.objectId)?.name ?? ''),
      value: (a, b) => worth(b) - worth(a),
    }[view.sort] ?? ((a, b) => a.slot - b.slot);
  const items = [...(bank.items ?? [])]
    .filter(i => !q || (catalog.get(i.objectId)?.name ?? '').toLowerCase().includes(q))
    .sort((a, b) => pins.has(b.objectId) - pins.has(a.objectId) || order(a, b));
  const stored = items.map(item => {
    const object = catalog.get(item.objectId),
      stack = [6, 11].includes(object?.type),
      pinned = pins.has(item.objectId);
    const row = h(
      'li',
      {draggable: 'true', title: describeItem(item, object), dataset: {bankSlot: item.slot}},
      h(
        'button',
        {
          type: 'button',
          class: `pin${pinned ? ' on' : ''}`,
          title: pinned ? 'Unstar (stop keeping it at the top)' : 'Star: keep it at the top',
          onclick: () => togglePin?.(item.objectId),
        },
        pinned ? '★' : '☆',
      ),
      icon(objects, object?.sprite),
      h('span', {class: 'grow'}, `${object?.name ?? 'Object'}${stack ? ` × ${item.quantity}` : ''}`),
      h(
        'button',
        {
          type: 'button',
          disabled: busy,
          onclick: () =>
            act('/api/bank', {
              action: 'withdrawItem',
              slot: item.slot,
              ...(stack ? {amount: item.quantity} : {}),
            }),
        },
        'Withdraw',
      ),
    );
    row.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/x-bank-slot', String(item.slot));
      e.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('dragover', e => {
      if ([...e.dataTransfer.types].includes('text/x-bank-slot')) {
        e.preventDefault();
        row.classList.add('drop-target');
      }
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
    row.addEventListener('drop', e => {
      e.preventDefault();
      row.classList.remove('drop-target');
      const from = Number(e.dataTransfer.getData('text/x-bank-slot'));
      if (from && from !== item.slot && !busy)
        act('/api/bank', {action: 'moveItem', slot: from, to: item.slot});
    });
    return row;
  });
  // Deposit all of one kind: a button per kind of thing in the bag (not gold, not worn).
  const kinds = new Map();
  for (const i of current.inventory?.items ?? []) {
    const o = catalog.get(i.objectId);
    if (i.equipped || !o || i.objectId === MONEY) continue;
    (kinds.get(i.objectId) ?? kinds.set(i.objectId, []).get(i.objectId)).push(i);
  }
  const deposits = [...kinds].map(([id, list]) => {
    const o = catalog.get(id),
      stack = [11].includes(o.type);
    return h(
      'button',
      {
        type: 'button',
        disabled: busy,
        title: `Deposit every ${o.name} you carry`,
        onclick: async () => {
          for (const i of list)
            await act('/api/bank', {
              action: 'depositItem',
              slot: i.slot,
              ...(stack ? {amount: i.value} : {}),
            });
        },
      },
      icon(objects, o.sprite),
      `${o.name}${list.length > 1 ? ` × ${list.length}` : ''}`,
    );
  });
  // "All" buttons: every coin you carry, or the whole balance.
  const carried = (current.inventory?.items ?? [])
    .filter(i => !i.equipped && i.objectId === MONEY)
    .reduce((n, i) => n + (i.value ?? 0), 0);
  root.replaceChildren(
    h('h3', {}, bank.npc?.name ?? 'Bank'),
    h('p', {}, 'Gold in the bank: ', h('span', {class: 'gold'}, bank.balance.toLocaleString())),
    h(
      'div',
      {class: 'button-row'},
      amount,
      h('button', {type: 'button', disabled: busy, onclick: () => gold('depositMoney')}, 'Deposit'),
      h('button', {type: 'button', disabled: busy, onclick: () => gold('withdrawMoney')}, 'Withdraw'),
    ),
    h(
      'div',
      {class: 'button-row'},
      h(
        'button',
        {
          type: 'button',
          id: 'bank-deposit-all',
          disabled: busy || !(carried > 0),
          onclick: () => act('/api/bank', {action: 'depositMoney', amount: carried}),
        },
        carried > 0 ? `Deposit all (${carried.toLocaleString()})` : 'Deposit all',
      ),
      h(
        'button',
        {
          type: 'button',
          id: 'bank-withdraw-all',
          disabled: busy || !(bank.balance > 0),
          onclick: () => act('/api/bank', {action: 'withdrawMoney', amount: bank.balance}),
        },
        'Withdraw all',
      ),
    ),
    h(
      'p',
      {class: 'fine'},
      `Worth in all: ${(bank.balance + (bank.items ?? []).reduce((n, i) => n + worth(i), 0)).toLocaleString()} gold (gold and what the items sell for)`,
    ),
    h('h3', {}, 'From your bag'),
    deposits.length ? h('div', {class: 'bank-deposits'}, deposits) : empty('Nothing to deposit.'),
    h('h3', {}, 'Stored items'),
    h(
      'div',
      {class: 'button-row bank-tools'},
      searchBox(),
      h(
        'select',
        {
          'aria-label': 'Sort stored items',
          onchange: e => {
            bankView.sort = e.target.value;
            refresh?.();
          },
        },
        ...[
          ['slot', 'In vault order'],
          ['name', 'By name'],
          ['value', 'By value'],
        ].map(([v, t]) => h('option', {value: v, selected: view.sort === v}, t)),
      ),
    ),
    stored.length
      ? h('ul', {class: 'list'}, stored)
      : empty(q ? 'Nothing stored matches.' : 'Nothing stored.'),
    h(
      'p',
      {class: 'fine'},
      'Double-click an item in your inventory to deposit it. Drag stored items to rearrange them; ☆ keeps one at the top.',
    ),
    ...guildVault(bank.guild, {current, catalog, objects, act, busy}),
  );
}
// The guild vault (server.mjs guildVaultAction): shared by the guild, at any bank.
function guildVault(vault, {current, catalog, objects, act, busy}) {
  if (!vault) return [];
  const kinds = new Map();
  for (const i of current.inventory?.items ?? []) {
    const o = catalog.get(i.objectId);
    if (i.equipped || !o || i.objectId === MONEY) continue;
    (kinds.get(i.objectId) ?? kinds.set(i.objectId, []).get(i.objectId)).push(i);
  }
  const give = [...kinds].map(([id, list]) => {
    const o = catalog.get(id),
      stack = o.type === 11;
    const i = list[0];
    return h(
      'button',
      {
        type: 'button',
        disabled: busy,
        title: `Put one ${o.name} in the guild vault`,
        onclick: () =>
          act('/api/bank', {action: 'guildDeposit', slot: i.slot, ...(stack ? {amount: i.value} : {})}),
      },
      icon(objects, o.sprite),
      o.name,
    );
  });
  const rows = [...vault.items]
    .sort((a, b) => a.slot - b.slot)
    .map(item => {
      const o = catalog.get(item.objectId),
        stack = [6, 11].includes(o?.type);
      return h(
        'li',
        {title: describeItem(item, o)},
        icon(objects, o?.sprite),
        h('span', {class: 'grow'}, `${o?.name ?? 'Object'}${stack ? ` × ${item.quantity}` : ''}`),
        vault.canWithdraw
          ? h(
              'button',
              {
                type: 'button',
                disabled: busy,
                onclick: () =>
                  act('/api/bank', {
                    action: 'guildWithdraw',
                    slot: item.slot,
                    ...(stack ? {amount: item.quantity} : {}),
                  }),
              },
              'Take',
            )
          : null,
      );
    });
  return [
    h('h3', {}, `Guild vault: ${vault.name} (${vault.items.length}/30)`),
    give.length ? h('div', {class: 'bank-deposits'}, give) : null,
    rows.length ? h('ul', {class: 'list'}, rows) : empty('The guild vault is empty.'),
    h(
      'p',
      {class: 'fine'},
      vault.canWithdraw
        ? 'Every member may put items in; veterans, lords and founders may take them out.'
        : 'Every member may put items in; veterans, lords and founders may take them out (ask one to promote you).',
    ),
  ];
}

export function renderRepair(root, {current, catalog, objects, act, busy}) {
  const repair = current?.repair;
  if (!repair) {
    root.replaceChildren(empty('You cannot repair items here!'));
    return;
  }
  const rows = (repair.items ?? []).map(r => {
    const item = current.inventory.items.find(i => i.slot === r.slot),
      object = item && catalog.get(item.objectId);
    const dur = durabilityPercent(item, object);
    return h(
      'li',
      {},
      icon(objects, object?.sprite),
      h('span', {class: 'grow'}, `${object?.name ?? 'Item'}${dur !== null ? ` (${dur}%)` : ''}`),
      h('span', {class: 'gold'}, `${r.cost} gold`),
    );
  });
  const total = (repair.items ?? []).reduce((n, r) => n + r.cost, 0);
  root.replaceChildren(
    h('h3', {}, repair.npc?.name ?? 'Repair'),
    repair.note ? npcTalk(repair.note) : '',
    rows.length ? h('ul', {class: 'list'}, rows) : empty('Nothing needs repair.'),
    h(
      'div',
      {class: 'button-row'},
      h(
        'button',
        {
          type: 'button',
          id: 'repair-all',
          class: 'primary',
          disabled: busy || !rows.length,
          onclick: () => act('/api/repair', {}),
        },
        rows.length ? `Repair all (${total} gold)` : 'Repair all',
      ),
    ),
  );
}

// The inspect window (clicking a player): who they are, what they wear, their description and
// anything the CLICKPLAYER script said.
const EQUIP_TYPES = {1: 'Weapon', 2: 'Shield', 3: 'Armor', 4: 'Helmet', 8: 'Ring', 10: 'Ranged weapon'};
export function renderInspect(root, i, {catalog, objects, act, busy, current}) {
  if (!i) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Click a player to inspect them.'));
    return;
  }
  document.getElementById('inspect-title').textContent = i.name;
  const facts = [
    i.className && i.level ? `Level ${i.level} ${i.className}` : i.className,
    i.guild ? `Guild: ${i.guild}` : null,
  ].filter(Boolean);
  const gear = (i.equipment ?? []).map(e => {
    const o = catalog?.get(e.objectId),
      icon = h('canvas', {width: 32, height: 32, class: 'inspect-icon'});
    if (o && objects) {
      const x = icon.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(objects, 0, (o.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
    }
    return h(
      'li',
      {},
      icon,
      h(
        'span',
        {},
        h('b', {}, e.name || o?.name || 'Unknown item'),
        h('small', {}, EQUIP_TYPES[o?.type] ?? ''),
      ),
    );
  });
  root.replaceChildren(
    facts.length ? h('p', {class: 'inspect-facts'}, facts.join(' · ')) : '',
    h('h3', {}, 'Equipped'),
    gear.length ? h('ul', {class: 'inspect-gear'}, ...gear) : h('p', {class: 'fine'}, 'Nothing equipped.'),
    h('h3', {}, 'Description'),
    h('p', {class: 'inspect-text'}, i.description || '(none)'),
    ...(i.notices?.length
      ? [h('h3', {}, 'Notes'), ...i.notices.map(n => h('p', {class: 'inspect-text'}, n.text))]
      : []),
    h(
      'div',
      {class: 'inspect-actions'},
      current?.party?.members?.some(m => m.id === i.id)
        ? h('span', {class: 'fine'}, 'In your party.')
        : h(
            'button',
            {
              type: 'button',
              disabled: busy,
              onclick: () => act('/api/party', {action: 'invite', playerId: i.id}),
            },
            'Invite to party',
          ),
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            const c = document.getElementById('chat-input');
            c.value = `/t ${i.name} `;
            c.focus();
          },
        },
        'Send a tell',
      ),
      h('button', {type: 'button', onclick: () => globalThis.odysseyReport?.('player', i.name)}, 'Report'),
    ),
  );
}

// A progress bar (its width set from script: the page's style policy refuses style attributes).
export function goalBar(pct) {
  const i = h('i');
  i.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  return h('div', {class: 'goal-bar'}, i);
}
// This week's guild goals and the ranking (game/guilds/goals.mjs).
function guildGoals(ranking) {
  if (!ranking) return [];
  const out = [];
  const mine = ranking.mine;
  if (mine) {
    const pct = Math.min(100, Math.floor((mine.kills * 100) / mine.target));
    out.push(
      h('h3', {}, 'Weekly goal'),
      h(
        'p',
        {},
        mine.done
          ? `Reached: ${mine.kills.toLocaleString()} monsters defeated this week (goal ${mine.target.toLocaleString()}). The reward is in the guild bank.`
          : `${mine.kills.toLocaleString()} of ${mine.target.toLocaleString()} monsters defeated by members this week (${pct}%).`,
      ),
      goalBar(pct),
      h(
        'p',
        {class: 'fine'},
        `Reaching it pays ${(mine.target * 25).toLocaleString()} gold into the guild bank. The goal is 250 monsters a member (750–5,000) and starts over each Monday (UTC).${mine.last ? ` Last week: ${mine.last.kills.toLocaleString()} of ${mine.last.target.toLocaleString()}${mine.last.done ? ' (reached)' : ''}.` : ''}`,
      ),
    );
  }
  if (ranking.ranking?.length)
    out.push(
      h('h3', {}, 'Guild ranking (this week)'),
      h(
        'ol',
        {class: 'list ranking'},
        ranking.ranking
          .slice(0, 10)
          .map(r =>
            h(
              'li',
              {class: mine?.id === r.id ? 'own' : ''},
              h('span', {class: 'grow'}, `${r.name}${r.fort ? ' 🏰' : ''}`),
              h(
                'span',
                {class: 'fine'},
                `${r.kills.toLocaleString()} / ${r.target.toLocaleString()}${r.done ? ' ✓' : ''} · ${r.members} member${r.members === 1 ? '' : 's'}`,
              ),
            ),
          ),
      ),
      h('p', {class: 'fine'}, '🏰 holds Darkcone Fort.'),
    );
  return out;
}
export function renderGuilds(root, {current, guildList, guildRanking, act, busy, refreshList}) {
  const view = current?.guild,
    g = view?.guild,
    rules = view?.rules;
  const parts = [];
  if (g) {
    const lord = g.rank >= 2;
    const invite = h('input', {maxlength: 15, placeholder: 'Character name', 'aria-label': 'Invite player'});
    const pay = h('input', {
      type: 'number',
      min: 1,
      step: 1,
      placeholder: 'Gold',
      'aria-label': 'Gold to pay',
    });
    guildSummary({act, busy, current, g, guildRanking, invite, lord, parts, pay, rules});
    guildDiplomacy({act, busy, g, guildList, lord, parts});
    if (g.motd)
      parts.push(h('h3', {}, 'Message of the day'), h('p', {class: 'npc-talk'}, `${g.motd} — ${g.motdBy}`));
    guildManagement({act, busy, g, lord, parts, rules});
    guildHall({act, busy, g, lord, parts, view});
    guildFooter({act, busy, g, parts});
  } else {
    if (view?.invite)
      parts.push(
        npcTalk(
          `You have been invited to join "${view.invite.name}". Joining costs ${rules.joinPrice} gold and requires level ${rules.joinLevel}.`,
        ),
        h(
          'div',
          {class: 'button-row'},
          h(
            'button',
            {
              type: 'button',
              class: 'primary',
              disabled: busy,
              onclick: () => act('/api/guild', {action: 'join'}),
            },
            'Join',
          ),
          h(
            'button',
            {type: 'button', disabled: busy, onclick: () => act('/api/guild', {action: 'decline'})},
            'Decline',
          ),
        ),
      );
    else parts.push(h('p', {}, 'You are not in a guild. A guild lord or founder must invite you to join.'));
    const name = h('input', {maxlength: 15, placeholder: 'Guild name', 'aria-label': 'New guild name'});
    if (rules)
      parts.push(
        h('h3', {}, 'Found a guild'),
        h(
          'p',
          {class: 'fine'},
          `Requires level ${rules.newLevel} and ${rules.newPrice.toLocaleString()} gold.`,
        ),
        h(
          'div',
          {class: 'button-row'},
          name,
          h(
            'button',
            {
              type: 'button',
              disabled: busy,
              onclick: () =>
                name.value.trim() && act('/api/guild', {action: 'create', name: name.value.trim()}),
            },
            'Found',
          ),
        ),
      );
  }
  if (!g) parts.push(...guildGoals(guildRanking));
  parts.push(
    h('h3', {}, 'All guilds'),
    (guildList ?? []).length
      ? h(
          'ul',
          {class: 'list'},
          guildList.map(x =>
            h(
              'li',
              {},
              h('span', {class: 'grow'}, x.name),
              h('span', {class: 'pill'}, `${x.members} members`),
            ),
          ),
        )
      : empty('No guilds exist yet.'),
    h('div', {class: 'button-row'}, h('button', {type: 'button', onclick: refreshList}, 'Refresh list')),
  );
  root.replaceChildren(...parts.filter(Boolean));
}

// The guild window: the guild, your rank, its members (with rank buttons for lords) and bank.
function guildSummary({act, busy, current, g, guildRanking, invite, lord, parts, pay, rules}) {
  parts.push(
    h('h3', {}, g.name),
    h(
      'p',
      {},
      `Your rank: ${g.rankName} · Guild bank: `,
      h('span', {class: 'gold'}, g.bank.toLocaleString()),
    ),
    h(
      'div',
      {class: 'button-row'},
      pay,
      h(
        'button',
        {
          type: 'button',
          disabled: busy,
          onclick: () => {
            const n = Number(pay.value);
            if (n > 0) act('/api/guild', {action: 'pay', amount: n});
          },
        },
        'Pay to bank',
      ),
    ),
    h('h3', {}, `Members (${g.members.length}/${rules.maxMembers})`),
    h(
      'ul',
      {class: 'list'},
      g.members.map(m =>
        h(
          'li',
          {},
          h('span', {class: 'grow'}, m.name),
          h('span', {class: 'pill'}, m.rankName),
          lord && m.rank <= g.rank && m.name.toUpperCase() !== (current.identity?.name ?? '').toUpperCase()
            ? [
                m.rank < g.rank
                  ? h(
                      'button',
                      {
                        type: 'button',
                        disabled: busy,
                        title: 'Promote',
                        onclick: () => act('/api/guild', {action: 'rank', slot: m.slot, rank: m.rank + 1}),
                      },
                      '▲',
                    )
                  : null,
                m.rank > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        disabled: busy,
                        title: 'Demote',
                        onclick: () => act('/api/guild', {action: 'rank', slot: m.slot, rank: m.rank - 1}),
                      },
                      '▼',
                    )
                  : null,
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'danger',
                    disabled: busy,
                    title: 'Remove',
                    onclick: () => act('/api/guild', {action: 'kick', slot: m.slot}),
                  },
                  '✕',
                ),
              ]
            : null,
        ),
      ),
    ),
    lord
      ? h(
          'div',
          {class: 'button-row'},
          invite,
          h(
            'button',
            {
              type: 'button',
              disabled: busy,
              onclick: () =>
                invite.value.trim() && act('/api/guild', {action: 'invite', target: invite.value.trim()}),
            },
            'Invite',
          ),
        )
      : null,
    ...guildGoals(guildRanking),
    h('h3', {}, 'Declarations'),
    g.declarations.length
      ? h(
          'ul',
          {class: 'list'},
          g.declarations.map(d =>
            h(
              'li',
              {},
              h('span', {class: 'grow'}, `${d.type === 1 ? 'War with' : 'Alliance with'} ${d.name}`),
              lord
                ? h(
                    'button',
                    {
                      type: 'button',
                      disabled: busy,
                      onclick: () => act('/api/guild', {action: 'undeclare', targetGuildId: d.guild}),
                    },
                    'Remove',
                  )
                : null,
            ),
          ),
        )
      : empty('None.'),
  );
}

// The guild window, lords: declaring war or alliance on other guilds.
function guildDiplomacy({act, busy, g, guildList, lord, parts}) {
  if (lord) {
    const others = (guildList ?? []).filter(x => x.id !== g.id);
    const target = h(
      'select',
      {'aria-label': 'Guild'},
      others.map(x => h('option', {value: x.id}, x.name)),
    );
    const type = h(
      'select',
      {'aria-label': 'Declaration type'},
      h('option', {value: 0}, 'Alliance'),
      h('option', {value: 1}, 'War'),
    );
    parts.push(
      others.length
        ? h(
            'div',
            {class: 'button-row'},
            target,
            type,
            h(
              'button',
              {
                type: 'button',
                disabled: busy,
                onclick: () =>
                  act('/api/guild', {
                    action: 'declare',
                    targetGuildId: Number(target.value),
                    type: Number(type.value),
                  }),
              },
              'Declare',
            ),
          )
        : null,
    );
  }
}

// The guild window, lords: the message of the day, sprite, inviting and kicking.
function guildManagement({act, busy, g, lord, parts, rules}) {
  if (lord) {
    const motd = h('input', {
      maxlength: 255,
      placeholder: 'New message of the day',
      'aria-label': 'Guild message of the day',
    });
    const sprite = h('input', {
      type: 'number',
      min: 1,
      max: 643,
      placeholder: 'Sprite #',
      'aria-label': 'Guild sprite number',
    });
    parts.push(
      h(
        'div',
        {class: 'button-row'},
        motd,
        h(
          'button',
          {
            type: 'button',
            disabled: busy,
            onclick: () =>
              motd.value.trim().length > 1 && act('/api/guild', {action: 'motd', text: motd.value.trim()}),
          },
          'Set',
        ),
      ),
      h(
        'div',
        {class: 'button-row'},
        sprite,
        h(
          'button',
          {
            type: 'button',
            disabled: busy,
            onclick: () => {
              const n = Number(sprite.value);
              if (n > 0) act('/api/guild', {action: 'sprite', sprite: n});
            },
          },
          `Uniform (${rules.spritePrice.toLocaleString()} gold)`,
        ),
        g.sprite > 0
          ? confirmButton(
              'Clear uniform',
              "Click again: clear your guild's sprite?",
              () => act('/api/guild', {action: 'clearSprite'}),
              busy,
            )
          : null,
      ),
    );
  }
}

// The guild window: the guild's hall (buying, upkeep, leaving it).
function guildHall({act, busy, g, lord, parts, view}) {
  parts.push(
    h('h3', {}, 'Hall'),
    h(
      'p',
      {},
      g.hall
        ? `Your guild owns ${g.hall.name}. Daily upkeep: ${g.upkeep.toLocaleString()} gold.`
        : 'Your guild has no hall.',
    ),
  );
  if (g.bank < 0)
    parts.push(
      h(
        'p',
        {class: 'status error'},
        `The guild owes ${(-g.bank).toLocaleString()} gold. Pay it before the due date or the guild is disbanded.`,
      ),
    );
  const here = view.hallHere;
  if (here)
    parts.push(
      h(
        'p',
        {class: 'fine'},
        `This is ${here.name}: ${here.price.toLocaleString()} gold, ${here.upkeep.toLocaleString()} upkeep per day${here.owner ? `, owned by ${here.owner.name}` : ''}.`,
      ),
    );
  if (lord && here && !here.owner && !g.hall)
    parts.push(
      h(
        'div',
        {class: 'button-row'},
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            disabled: busy,
            onclick: () => act('/api/guild', {action: 'buyHall'}),
          },
          `Buy ${here.name}`,
        ),
      ),
    );
  if (lord && g.hall)
    parts.push(
      h(
        'div',
        {class: 'button-row'},
        h(
          'button',
          {type: 'button', disabled: busy, onclick: () => act('/api/guild', {action: 'leaveHall'})},
          'Move out of hall',
        ),
      ),
    );
}

// The guild window: chat and command help, leaving the guild.
function guildFooter({act, busy, g, parts}) {
  parts.push(
    h(
      'p',
      {class: 'fine'},
      `Guild chat: /guild chat <message>. Kills ${g.kills} · Deaths ${g.deaths}. Guilds need three members each day or they disband.`,
    ),
    h(
      'div',
      {class: 'button-row'},
      h(
        'button',
        {
          type: 'button',
          class: 'danger',
          disabled: busy,
          onclick: () => act('/api/guild', {action: 'leave'}),
        },
        'Leave guild',
      ),
      g.rank === 3
        ? h(
            'button',
            {
              type: 'button',
              class: 'danger',
              disabled: busy,
              onclick: () => act('/api/guild', {action: 'disband'}),
            },
            'Disband guild',
          )
        : null,
      g.rank === 3
        ? confirmButton(
            'Reset guild stats',
            'Click again: reset kills and deaths? Personal stats are kept.',
            () => act('/api/guild', {action: 'resetStats'}),
            busy,
          )
        : null,
    ),
  );
}
