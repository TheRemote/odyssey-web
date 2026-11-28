// Audited encounter UI: monsters and drops are server-owned.
// DirectXClient/modOdyssey.bas:1481-1524: four directions, THREE frames each.
export function monsterFrame(monster) {
  if(!Number.isInteger(monster?.direction) || monster.direction<0 || monster.direction>3
    || !Number.isInteger(monster.sprite) || monster.sprite<1 || monster.sprite>643)return null;
  return {x:monster.direction*3*32,y:(monster.sprite-1)*32};
}
export function renderCombat(root, combat, disabled, onAttack, feedback = '') {
  root.replaceChildren();
  if (!combat || !combat.supported) {
    const p = document.createElement('p');
    p.className = 'small-note';
    p.textContent = combat?.message || 'Combat is not enabled on this map.';
    root.append(p);
    return;
  }
  const heading = document.createElement('p');
  heading.className = 'small-note';
  heading.textContent = combat.message;
  const status = document.createElement('p');
  status.id = 'combat-status';
  status.className = 'small-note';
  status.setAttribute('role', 'status');
  status.textContent = feedback;
  root.append(heading, status);
  const list = document.createElement('ul');
  list.className = 'combat-list';
  if (!combat.monsters.length) {
    const li = document.createElement('li');
    li.className = 'small-note';
    li.textContent = 'No live monsters yet — reset spawning and 50 ms replenishment use the original map definitions.';
    list.append(li);
  }
  for (const m of combat.monsters) {
    const li = document.createElement('li');
    li.className = 'combat-monster';
    const name = document.createElement('strong');
    name.textContent = m.name;
    if (m.targeted) {
      const hunt = document.createElement('em');
      hunt.className = 'combat-hunting';
      hunt.textContent = ' hunting you';
      name.append(hunt);
    }
    const bar = document.createElement('meter');
    bar.min = 0;
    bar.max = Math.max(1, m.maxHp);
    bar.value = Math.max(0, m.hp);
    bar.setAttribute('aria-label', `${m.name} health`);
    const hp = document.createElement('span');
    hp.textContent = `${m.hp}/${m.maxHp}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Attack';
    button.disabled = disabled;
    button.addEventListener('click', () => onAttack(Number(String(m.instanceId).slice(String(m.instanceId).indexOf(':') + 1))));
    li.append(name, bar, hp, button);
    list.append(li);
  }
  root.append(list);
  const note = document.createElement('p');
  note.className = 'small-note';
  note.textContent = 'Attack from up to two tiles away. Move within sight to attract a monster; pursuit is the original greedy/side-step algorithm, not A*. Loot stays on the corpse tile: walk there and press G. Unsupported hooks and gear fail closed.';
  root.append(note);
}
