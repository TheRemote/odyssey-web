// Canvas HUD ported from DirectXClient: DrawStats (modOdyssey.bas) and
// RefreshInventory / DrawSelection / RealDraw*Object (modInterface.bas).
export const EQUIP_TYPES = [1, 2, 3, 4, 8]; // weapon, shield, armour, helmet, ring → equipment row slots 21–25
export const nextLevelXp = level => Math.floor(1000 * level ** 1.3);

function text3d(ctx, text, cx, top) {
  ctx.fillStyle = '#000';
  ctx.fillText(text, cx + 1, top + 1);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, cx, top);
}
// Interface art may be a high-resolution version: draw it at its layout size,
// smoothly; item sprites stay pixel-crisp.
function drawArt(ctx, image, w, h) {
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, w, h);
  ctx.imageSmoothingEnabled = smooth;
}
// w: the drawing width (the original's bars are 150 wide; the card stretches them to its column).
// anim: {hp:{shown,trail},…} from fx.mjs BarAnim (the bars ease and leave a trail); pulse:
// 0-1 red over the health bar when low.
export function drawStats(ctx, bars, state, character, inventoryLevel, w = 150, anim = null, pulse = 0) {
  ctx.clearRect(0, 0, w, 45);
  drawArt(ctx, bars, w, 45);
  ctx.font = 'bold 9px Verdana,Tahoma,sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const level = inventoryLevel ?? character?.level ?? 1;
  const rows = [
    [state?.hp, state?.maxHp, 0],
    [state?.energy, state?.maxEnergy, 12],
    [state?.mana, state?.maxMana, 24],
    [character?.experience, character ? nextLevelXp(level) : 0, 36],
  ];
  const keys = ['hp', 'energy', 'mana', 'xp'];
  rows.forEach(([value, max, top], i) => {
    const v = Math.max(0, Number(value) || 0),
      m = Math.max(0, Number(max) || 0),
      p = m > 0 ? Math.min(1, v / m) : 0;
    const a = anim?.[keys[i]],
      shown = a ? a.shown : p,
      trail = a ? a.trail : shown;
    // stats.rsc bars are 10 rows tall (0–9, 12–21, 24–33, 36–45); blank the whole bar height.
    ctx.fillStyle = '#000';
    ctx.fillRect(Math.floor(w * shown), top, w - Math.floor(w * shown), 10);
    if (trail > shown) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(Math.floor(w * shown), top, Math.ceil(w * (trail - shown)), 10);
    }
    if (i === 0 && pulse > 0) {
      ctx.fillStyle = `rgba(255,40,40,${(0.35 * pulse).toFixed(3)})`;
      ctx.fillRect(0, top, w, 10);
    }
    if (m > 0) text3d(ctx, `${Math.floor(p * 100)}% ${v}/${m}`, w / 2, top);
  });
}
export function slotOrigin(slot) {
  // Slots 1–20 bag (5×4), 21–25 equipment row (Y+2 offset, as in RealDrawEquippedObject).
  const i = slot - 1,
    x = 2 + 36 * (i % 5),
    y = 2 + 36 * Math.floor(i / 5) + (slot > 20 ? 2 : 0);
  return {x, y};
}
export function slotAt(px, py) {
  const slot = Math.floor(px / 36) + Math.floor(py / 36) * 5 + 1;
  return Math.max(1, Math.min(25, slot));
}
// Map equipped bag items onto the five equipment positions.
export function equipmentRow(items, catalog) {
  const row = new Array(5).fill(null);
  for (const item of items ?? []) {
    if (!item.equipped) continue;
    if (item.slot > 20 && item.slot <= 25) {
      row[item.slot - 21] = item;
      continue;
    }
    const type = catalog.get(item.objectId)?.type,
      index = EQUIP_TYPES.indexOf(type === 10 ? 1 : type);
    if (index >= 0 && !row[index]) row[index] = item;
  }
  return row;
}
export function drawObject(ctx, objects, sprite, x, y) {
  if (Number.isInteger(sprite) && sprite > 0 && sprite * 32 <= objects.height)
    ctx.drawImage(objects, 0, (sprite - 1) * 32, 32, 32, x, y, 32, 32);
}
// The bag's frame in the interface's Homeric style (not the original inventory.rsc): a panel
// of dark fired clay, each slot a recessed well with a bronze rim, lit from the top left.
function drawBagFrame(ctx, w = 181, h = 145) {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#24160e');
  bg.addColorStop(1, '#160d07');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  for (let slot = 1; slot <= 20; slot++) {
    const {x, y} = slotOrigin(slot);
    // the rim: bronze, brighter on the top and left edges
    ctx.fillStyle = '#3d2715';
    ctx.fillRect(x - 1, y - 1, 34, 34);
    ctx.fillStyle = '#b08d57';
    ctx.fillRect(x - 1, y - 1, 34, 1);
    ctx.fillRect(x - 1, y - 1, 1, 34);
    ctx.fillStyle = '#5b3a21';
    ctx.fillRect(x - 1, y + 32, 34, 1);
    ctx.fillRect(x + 32, y - 1, 1, 34);
    // the well: dark, a soft shadow under the top edge
    const g = ctx.createLinearGradient(0, y, 0, y + 32);
    g.addColorStop(0, '#070402');
    g.addColorStop(0.25, '#120a05');
    g.addColorStop(1, '#1a100a');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 32, 32);
  }
}
export function drawInventory(ctx, {background, objects}, inventory, catalog, selected) {
  ctx.clearRect(0, 0, 181, 181);
  drawBagFrame(ctx);
  const items = inventory?.items ?? [];
  // Bag items (slots 1–20); a cyan backing marks a bag item that is in use (loaded ammo).
  for (const item of items) {
    if (item.slot > 20) continue;
    const {x, y} = slotOrigin(item.slot);
    // in use (loaded ammo): a warm bronze glow in its well
    if (item.equipped) {
      const g = ctx.createRadialGradient(x + 16, y + 16, 2, x + 16, y + 16, 18);
      g.addColorStop(0, 'rgba(233,196,106,0.55)');
      g.addColorStop(1, 'rgba(233,196,106,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 32, 32);
    }
    drawObject(ctx, objects, catalog.get(item.objectId)?.sprite, x, y);
    qualityFrame(ctx, item, catalog, x, y);
  }
  // Equipment row (EquippedObject 1–5): items equipped out of the bag.
  equipmentRow(items, catalog).forEach((item, i) => {
    if (!item) return;
    const {x, y} = slotOrigin(21 + i);
    drawObject(ctx, objects, catalog.get(item.objectId)?.sprite, x, y);
    qualityFrame(ctx, item, catalog, x, y);
  });
  if (selected) {
    // modInterface.bas DrawSelection: the equipment row's square sits 1 px lower (the items
    // 2 px), so its bottom edge stays inside the 181 px inventory.
    const {x} = slotOrigin(selected),
      y = 2 + 36 * Math.floor((selected - 1) / 5) + (selected > 20 ? 1 : 0);
    ctx.save();
    ctx.strokeStyle = '#f0cf7a';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(233,196,106,0.8)';
    ctx.shadowBlur = 4;
    ctx.strokeRect(x - 1.25, y - 1.25, 34.5, 34.5);
    ctx.restore();
  }
}
// Resolve a 1–25 HUD slot to the bag item it shows.
export function itemAtSlot(slot, inventory, catalog) {
  const items = inventory?.items ?? [];
  if (slot <= 20) return items.find(i => i.slot === slot) ?? null;
  return equipmentRow(items, catalog)[slot - 21];
}
// null: no wear to show (no item, or an Indestructible one: object flag 2).
export function durabilityPercent(item, object) {
  if (!item || !object || (object.flags ?? 0) & 2) return null;
  const max = [1, 2, 3, 4].includes(object.type)
    ? object.data?.[0] * 10
    : object.type === 8
      ? object.data?.[1] * 10
      : 0;
  if (!(max > 0) || item.durability == null) return null;
  return Math.min(100, Math.floor((item.durability / max) * 100));
}
// DirectXClient modInterface.bas RealDrawCurInvObject: the item text in the original
// layout. classes: the class list (for "Cannot be used by").
//   Money [285] · ammunition · "Weapon (+N Damage)" · "Armor (+N Defense, +N Magic Defense)"
//   · "(Ring) +N Damage" · Condition (DurString) · Requirements, then the object's flags and
//   its sell price.
export function durabilityString(item, object) {
  if (object.flags & 2) return 'Indestructible';
  const b = durabilityPercent(item, object) ?? 0;
  return `${b >= 88 ? 'Excellent' : b >= 65 ? 'Fair' : b >= 45 ? 'Average' : b >= 20 ? 'Seen Better Days' : 'About to Break'} (${b}%)`;
}
function requirements(object, classes = []) {
  let text =
    object.levelRequired > 0 ? `Requirements:  Level ${object.levelRequired}` : 'Requirements:  <None>';
  const barred = classes.filter((c, i) => object.classRestrictionMask & (1 << i)).map(c => c.name);
  if (barred.length) text += `\nCannot be used by: ${barred.join(', ')}`;
  return text;
}
export function describeItem(item, object, classes = []) {
  if (!item) return '';
  const lines = [item.displayName || object?.name || `Object ${item.objectId}`];
  if (item.bonuses?.length)
    lines.push(`Bonus (${item.bonuses.map(b => `+${b.value} ${b.stat}`).join(', ')})`);
  if (!object) return lines.join('\n');
  const d = object.data ?? [],
    condition = `Condition: ${durabilityString(item, object)}`,
    req = requirements(object, classes);
  switch (object.type) {
    case 6:
      lines.push(`[${item.value}]`);
      break;
    case 11:
      lines.push('Ammunition', `[${item.value}]`, `+${d[0] ?? 0} Damage`, req);
      break;
    case 1:
      lines.push(`Weapon (+${d[1] ?? 0} Damage)`, condition, req);
      break;
    case 10:
      lines.push(`Projectile Weapon (+${d[0] ?? 0} Damage)`, req);
      break;
    case 2:
    case 3:
    case 4:
      lines.push(
        `${{2: 'Shield', 3: 'Armor', 4: 'Helm'}[object.type]} (+${d[1] ?? 0} Defense, +${d[2] ?? 0} Magic Defense)`,
        condition,
        req,
      );
      break;
    case 8:
      lines.push(`(Ring) +${d[2] ?? 0} ${(d[0] ?? 0) === 0 ? 'Damage' : 'Defense'}`, condition, req);
      break;
  }
  const f = object.flags ?? 0;
  if (f & 1) lines.push('Cannot be repaired');
  if (f & 4) lines.push('Does not drop on death');
  if (f & 8) lines.push('Two Handed - Cannot use a shield');
  if (f & 64) lines.push('Cannot be traded');
  if (object.sellPrice > 0) lines.push(`Sells for ${object.sellPrice} gold`);
  return lines.join('\n');
}

// Item quality for its name's colour (a web-port help): rare (two or more bonuses), magic (a
// bonus or an affix name), special (a key, or one that cannot be traded), or common.
export const RARITY = {common: '#e8e8e8', magic: '#6aa8ff', rare: '#c77dff', special: '#ffd34d'};
export function rarity(item, object) {
  const bonuses = item?.bonuses?.length ?? 0;
  if (bonuses >= 2) return 'rare';
  if (bonuses === 1 || (item?.displayName && object && item.displayName !== object.name)) return 'magic';
  // Keys (type 7) are plain items here: no gold outline for the Elder Key and the like.
  if (object && (object.flags ?? 0) & 64) return 'special';
  return 'common';
}
// What an item adds compared with the one worn in its place: [[label, difference], ...].
const SLOT = t => (t === 10 ? 1 : t);
function itemNumbers(object) {
  const d = object?.data ?? [];
  switch (object?.type) {
    case 1:
      return {Damage: d[1] ?? 0};
    case 10:
      return {Damage: d[0] ?? 0};
    case 2:
    case 3:
    case 4:
      return {Defense: d[1] ?? 0, 'Magic Defense': d[2] ?? 0};
    case 8:
      return (d[0] ?? 0) === 0 ? {Damage: d[2] ?? 0} : {Defense: d[2] ?? 0};
    default:
      return null;
  }
}
export function compareItem(item, object, inventory, catalog) {
  const mine = itemNumbers(object);
  if (!mine || item?.equipped) return null;
  const worn = (inventory?.items ?? []).find(
    i => i.equipped && SLOT(catalog.get(i.objectId)?.type) === SLOT(object.type),
  );
  const theirs = worn ? (itemNumbers(catalog.get(worn.objectId)) ?? {}) : {};
  return {
    worn: worn ? worn.displayName || catalog.get(worn.objectId)?.name : null,
    changes: Object.keys({...mine, ...theirs})
      .map(k => [k, (mine[k] ?? 0) - (theirs[k] ?? 0)])
      .filter(([, v]) => v !== 0),
  };
}
// A thin frame in the item's quality colour (none for common items).
function qualityFrame(ctx, item, catalog, x, y) {
  const q = rarity(item, catalog.get(item.objectId));
  if (q === 'common') return;
  ctx.save();
  ctx.strokeStyle = RARITY[q];
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 1.5, y + 1.5, 29, 29);
  ctx.restore();
}
