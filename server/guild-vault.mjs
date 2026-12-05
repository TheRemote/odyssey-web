// The guild vault: what a member sees, and storing or taking items and gold.

// Called once by createServer (server.mjs).
export function setupGuildVault(ctx) {
  const self = {ctx};
  const {bankEngine, guildService} = ctx;
  return {
    guildVaultAction: (...a) => guildVaultAction(self, ...a),
    guildVaultView: (session, bank) => guildVaultView(self, session, bank),
  };
}

function guildVaultView(self, session, bank) {
  const {guildService} = self.ctx;

  const found = guildService.lookup(session);
  if (!found) return bank;
  return {
    ...bank,
    guild: {
      name: found.guild.name,
      canWithdraw: found.rank >= 1,
      items: structuredClone(found.guild.vault ?? []),
    },
  };
}

function guildVaultAction(self, session, place, {action, slot, amount}) {
  const {bankEngine, guildService} = self.ctx;

  const found = guildService.lookup(session);
  if (!found) return {ok: false, event: 'blocked', message: 'You are not in a guild.'};
  const take = action === 'guildWithdraw';
  if (take && found.rank < 1)
    return {
      ok: false,
      event: 'blocked',
      message: 'Only veterans, lords and founders may take from the guild vault.',
    };
  const proxy = {
    state: session.state,
    inventory: session.inventory,
    bank: {balance: 0, capacity: 30, items: structuredClone(found.guild.vault ?? [])},
  };
  const r = bankEngine.action(
    proxy,
    place,
    {action: take ? 'withdrawItem' : 'depositItem', slot, ...(amount !== undefined ? {amount} : {})},
    {actor: session},
  );
  if (!r.ok)
    return {
      ok: false,
      event: 'blocked',
      message: r.message.replace(
        'Destination is full.',
        take ? 'Your bag is full.' : 'The guild vault is full (30 kinds of item).',
      ),
      ...(r.notices ? {notices: r.notices} : {}),
    };
  found.guild.vault = proxy.bank.items;
  return {
    ok: true,
    event: 'bank',
    message: take ? 'Taken from the guild vault.' : 'Deposited into the guild vault.',
    ...(r.notices ? {notices: r.notices} : {}),
  };
}
