// /api/inspector/*: the staff inspector (content edits, scripts, players, reports, backups).
import path from 'node:path';
import {HttpError, body, checkOrigin} from '../common.mjs';
import {KINDS, blankWorldMap, blankLike} from '../../game/editor/content.mjs';
import {NEXT} from '../context.mjs';
import {WORLD_FIELDS, WORLD_GROUPS, validateWorldOptions} from '../../game/world/options.mjs';
import {blankQuest} from '../../game/quests/quests.mjs';
import {checkScript, SCRIPT_NAME, MAX_SCRIPT_SOURCE} from '../../game/scripting/check.mjs';
import {mkdirSync, readdirSync, copyFileSync} from 'node:fs';
import {objectUsage, npcUsage, monsterUsage} from '../../game/editor/usage.mjs';
import {packMap} from '../../game/world/map.mjs';
import {applyProposal, learnWorld, scanMaps, sortProposals} from '../../game/editor/map-fix.mjs';

// /api/inspector/*; NEXT for any other request.
export async function inspectorRoutes(ctx, h) {
  const {json, req, sessionParam, url} = h;
  const {busy, contentEdits, getSession, inspectorContent, reports, sessions, worldDefaults, worldOptions} =
    ctx;
  if (url.pathname.startsWith('/api/inspector/')) {
    const post = req.method === 'POST';
    if (post) checkOrigin(req);
    // A map save carries the chunks that changed (a large map's edit can be several MB).
    // A map save can be several MB, but only staff named in the X-Session-Id header (checked
    // before the body is read) may send that much; anyone else is held to 512 KB.
    const knownStaff = () => {
      const s = sessions.get(req.headers['x-session-id']);
      return (s?.access ?? 0) >= 1;
    };
    const data = post
      ? await body(req, url.pathname === '/api/inspector/save' && knownStaff() ? 16 * 1024 * 1024 : 524288)
      : {...Object.fromEntries(url.searchParams), sessionId: sessionParam()};
    busy(`inspector ${req.method} ${url.pathname}`);
    if (post && req.headers['x-session-id'] && data.sessionId !== req.headers['x-session-id'])
      throw new HttpError(400, 'Session mismatch.');
    const staff = getSession(data.sessionId);
    if ((staff.access ?? 0) < 1)
      throw new HttpError(403, 'The inspector is for staff accounts (access level 1 or higher).');
    const route = url.pathname.slice('/api/inspector/'.length);
    // Saving, as in the original: maps with access 1 (Upload Map); objects, monsters, NPCs,
    // guild halls and magic with access 2 (Save Object/Monster, Upload NPC/Hall Data, Save
    // Magic). Quests (a port addition) also need 2, like scripts. Viewing needs 1.
    const canEdit = kind => {
      const need = kind === 'maps' ? 1 : 2;
      if ((staff.access ?? 0) < need)
        throw new HttpError(403, `Saving ${kind} needs access level ${need} or higher.`);
    };
    if (route === 'content' && !post) return json(200, inspectorContent(staff));
    // The staff dashboard: who is online and where, and the recent errors, deaths and items.
    // Reports: the list (newest first) and setting a report's status and note.
    if (route === 'reports' && !post) return json(200, {reports: reports.list(), open: reports.open()});
    if (route === 'reports' && post) return updateReport(ctx, {data, json, staff});
    if (route === 'dashboard' && !post) return getDashboard(ctx, {json});
    // Backup now (access 2+): the world saved, then the save files copied to backups/manual-<time>.
    if (route === 'backup' && post) return await backup(ctx, {json, staff});
    // The map in its compact stored form (12x12 chunks of packed tiles).
    // Where an object or monster is used (game/editor/usage.mjs), from the live data.
    if (route === 'usage' && !post) return getUsage(ctx, {data, json});
    // Whether a map can be reached from the main world, and the ways into it.
    if (route === 'reach' && !post) return await getReach(ctx, {data, json});
    if (route === 'map' && !post) return getMap(ctx, {data, json});
    // Map fixes (game/editor/map-fix.mjs): what looks wrong across the maps, for review; applying
    // one saves its map as the map editor does (access 1).
    if (route === 'map-fixes' && !post) return getMapFixes(ctx, {json});
    if (route === 'map-fixes' && post) return applyMapFix(ctx, {canEdit, data, json, staff});
    if (route === 'script' && !post) return getScript(ctx, {data, json});
    // Text in the scripts: every line that contains it (the Scripts tab's search).
    if (route === 'script-search' && !post) return searchScripts(ctx, {data, json});
    // Syntax and compile check (the original client compiled with MBSC before upload).
    if (route === 'script-check' && post) return checkScriptSource(ctx, {data, json});
    // modProcess.bas Case 60 Change Script: access 2+, an empty script deletes it.
    if ((route === 'script-save' || route === 'script-revert') && post)
      return saveOrRevertScript(ctx, {data, json, route, staff});
    // World.Flag(0–255) (modScript.bas GetFlag/SetFlag): one server-wide table
    // the scripts share. Staff view it; access 2+ edit it (the original staff
    // COMMAND3 script had setsflag/getsflag for the same thing).
    if (route === 'flags' && !post) return getFlags(ctx, {json, staff});
    if (route === 'flag-set' && post) return setFlag(ctx, {data, json, staff});
    // World options (frmOptions "Odyssey Server Options"): staff view them;
    // access 3+ change them (the same level as /god motd).
    if (route === 'world' && !post)
      return json(200, {
        fields: WORLD_FIELDS,
        groups: WORLD_GROUPS,
        options: worldOptions,
        defaults: worldDefaults,
        edited: Object.keys(contentEdits.world),
        editable: (staff.access ?? 0) >= 3,
      });
    if ((route === 'world-save' || route === 'world-revert') && post)
      return saveOrRevertWorld(ctx, {data, json, route, staff});
    if (route === 'new' && post) return newRecord(ctx, {data, json});
    if (route === 'save' && post) return saveRecord(ctx, {canEdit, data, json, staff});
    // Delete a map: its number becomes blank (as in the original, every number 1-3000
    // is a map; players there stand on a blank map until warped). Reverting it
    // restores the original. A map made in the inspector is simply removed (revert).
    if (route === 'delete' && post) return deleteRecord(ctx, {canEdit, data, json, staff});
    if (route === 'revert' && post) return revertRecord(ctx, {canEdit, data, json});
    throw new HttpError(404, 'Unknown inspector request.');
  }
  return NEXT;
}

// POST reports: a report's status and staff note.
function updateReport(ctx, {data, json, staff}) {
  const {reports} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'id', 'status', 'note'].includes(k)) ||
    typeof data.id !== 'string'
  )
    throw new HttpError(400, 'Invalid report change.');
  const r = reports.update(
    data.id,
    {status: data.status, note: data.note},
    staff.name || staff.accountUsername,
  );
  if (!r.ok) throw new HttpError(400, r.message);
  return json(200, {ok: true, report: r.report, open: reports.open()});
}

// GET dashboard: who is online, timings, recent errors, deaths and valuable items.
function getDashboard(ctx, {json}) {
  const {backupList, maps, perf, reports, staffLog} = ctx;
  const online = Object.entries(ctx.liveRuntime.players()).map(([slot, s]) => ({
    slot: Number(slot),
    name: s.name,
    account: s.accountUsername,
    access: s.access ?? 0,
    level: s.inventory?.level ?? 0,
    map: s.state.mapId,
    mapName: maps.get(s.state.mapId)?.name ?? '',
    x: s.state.x,
    y: s.state.y,
    hp: s.state.hp,
    maxHp: s.state.maxHp,
    dead: !!s.death,
  }));
  return json(200, {
    online,
    errors: staffLog.errors,
    deaths: staffLog.deaths,
    items: staffLog.items,
    backups: backupList(),
    openReports: reports.open(),
    perf: perf.report(),
  });
}

// POST backup: copy the save files to backups/ (access 2).
async function backup(ctx, {json, staff}) {
  const {backupList, saveFile, saveWorldNow} = ctx;
  if ((staff.access ?? 0) < 2) throw new HttpError(403, 'Backups need access level 2 or higher.');
  if (!saveFile) throw new HttpError(400, 'This server has no save file.');
  await saveWorldNow?.();
  const dir = path.join(
    path.dirname(saveFile),
    'backups',
    `manual-${new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d+Z$/, 'Z')}`,
  );
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const base = path.basename(saveFile, '.json');
  const files = readdirSync(path.dirname(saveFile)).filter(f => f.startsWith(base) && f.endsWith('.json'));
  for (const f of files) copyFileSync(path.join(path.dirname(saveFile), f), path.join(dir, f));
  console.log(`[god] ${staff.name ?? staff.user} backed up the save (${files.length} files) to ${dir}`);
  return json(200, {
    ok: true,
    message: `Backed up ${files.length} files to ${path.basename(dir)}.`,
    backups: backupList(),
  });
}

// GET usage: where an object, monster or NPC is used.
function getUsage(ctx, {data, json}) {
  const {catalog, maps, monsterCatalog, npcCatalog, scriptRuntime} = ctx;
  const id = Number(data.id);
  if (!['objects', 'monsters', 'npcs'].includes(data.kind) || !Number.isInteger(id) || id < 1 || id > 65535)
    throw new HttpError(400, 'Invalid usage request.');
  const used =
    data.kind === 'objects'
      ? objectUsage(id, {
          maps,
          npcs: npcCatalog.npcs,
          monsters: monsterCatalog.monsters,
          objects: catalog.objects,
          rows: scriptRuntime.rows,
        })
      : data.kind === 'npcs'
        ? npcUsage(id, {maps})
        : monsterUsage(id, {maps, rows: scriptRuntime.rows});
  return json(200, {used});
}

// GET reach: which maps can be reached from a map, and how.
async function getReach(ctx, {data, json}) {
  const {maps, reachOf, worldReach} = ctx;
  const id = Number(data.id);
  if (!Number.isInteger(id) || !maps.has(id)) throw new HttpError(404, 'No such map.');
  const work = worldReach(),
    done = await Promise.race([work, new Promise(r => setTimeout(() => r(null), 8000).unref?.())]);
  if (!done) return json(202, {pending: true});
  return json(200, reachOf(id, done));
}

// GET map: a world map for the editor, with its original record.
function getMap(ctx, {data, json}) {
  const {contentEdits, maps, originalRecord} = ctx;
  const id = Number(data.id),
    map = maps.get(id);
  if (!map) {
    const to = maps.retiredTo(id);
    throw new HttpError(
      404,
      to ? `Map ${id} was merged into map ${to.map} (its block starts at ${to.x}, ${to.y}).` : 'No such map.',
    );
  }
  // New zones and areas take ids above MaxMaps that no map uses yet.
  let zone = 3000,
    area = 3000;
  for (const m of maps.values()) {
    for (const z of m.zones ?? []) zone = Math.max(zone, z.id);
    for (const a of m.spawns ?? []) area = Math.max(area, a.id);
  }
  return json(200, {
    map: packMap(map),
    stored: maps.stored(id),
    edited: Object.hasOwn(contentEdits.maps, String(id)),
    deleted: contentEdits.maps[id]?.deleted === true ? {name: contentEdits.maps[id].name ?? ''} : null,
    original: !!originalRecord('maps', id),
    free: {zone: zone + 1, area: area + 1},
  });
}

// GET script: a script's source and whether it is an original.
function getScript(ctx, {data, json}) {
  const {contentEdits, originalScripts, scriptSource} = ctx;
  const name = String(data.name ?? '').toUpperCase(),
    source = scriptSource(name);
  if (source === null) throw new HttpError(404, 'No such script.');
  return json(200, {
    name,
    source,
    edited: Object.hasOwn(contentEdits.scripts, name),
    original: originalScripts.has(name),
  });
}

// GET script-search?text=: the lines of the scripts (as they are now, edits included) that contain
// the text, ignoring case: [{name, line, text}], at most 300 (truncated says if there were more).
const SEARCH_LIMIT = 300;
function searchScripts(ctx, {data, json}) {
  const {presentHooks, scriptSource} = ctx;
  const text = String(data.text ?? '');
  if (text.trim().length < 2 || text.length > 100)
    throw new HttpError(400, 'Search for 2 to 100 characters.');
  const want = text.toLowerCase(),
    matches = [];
  let truncated = false;
  for (const name of [...presentHooks].sort()) {
    const source = scriptSource(name);
    if (!source?.toLowerCase().includes(want)) continue;
    const lines = source.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++)
      if (lines[i].toLowerCase().includes(want)) {
        if (matches.length === SEARCH_LIMIT) {
          truncated = true;
          break;
        }
        matches.push({name, line: i + 1, text: lines[i].trim().slice(0, 200)});
      }
    if (truncated) break;
  }
  return json(200, {text, matches, truncated});
}

// POST script-check: the checker's diagnostics for a source.
function checkScriptSource(ctx, {data, json}) {
  const {scriptCheckOptions} = ctx;
  if (typeof data.source !== 'string') throw new HttpError(400, 'Script source required.');
  return json(200, checkScript(data.source, {name: String(data.name ?? 'script'), ...scriptCheckOptions()}));
}

// POST script-save / script-revert (access 2).
function saveOrRevertScript(ctx, {data, json, route, staff}) {
  const {
    applyScript,
    contentEdits,
    contentStore,
    guideChanged,
    originalScripts,
    perf,
    questRoutes,
    scriptCheckOptions,
    scriptRuntime,
    scriptSource,
  } = ctx;
  if ((staff.access ?? 0) < 2)
    throw new HttpError(403, 'Editing scripts needs access level 2 (God) or higher.');
  const name = String(data.name ?? '');
  if (!SCRIPT_NAME.test(name))
    throw new HttpError(400, 'Script names are 1–25 letters, digits or underscores.');
  const key = name.toUpperCase(),
    before = contentEdits.scripts[key];
  let edit;
  if (route === 'script-revert') {
    if (before === undefined) throw new HttpError(400, 'That script has no edits to revert.');
    edit = undefined;
  } else {
    if (typeof data.source !== 'string' || data.source.length > MAX_SCRIPT_SOURCE)
      throw new HttpError(400, 'Script source required (up to 65536 characters).');
    const source = data.source.replace(/\r\n?/g, '\r\n');
    if (!source.trim()) edit = originalScripts.has(key) ? {name: key, deleted: true} : undefined;
    else {
      const check = checkScript(source, {name: key, ...scriptCheckOptions()});
      if (!check.ok)
        return json(400, {
          error: `${check.errors.length} error(s): the script was not saved.`,
          errors: check.errors,
        });
      edit = originalScripts.get(key)?.source === source ? undefined : {name: key, source};
    }
  }
  if (edit === undefined) delete contentEdits.scripts[key];
  else contentEdits.scripts[key] = edit;
  try {
    contentStore.save();
  } catch (error) {
    if (before === undefined) delete contentEdits.scripts[key];
    else contentEdits.scripts[key] = before;
    throw error;
  }
  applyScript(key, edit);
  perf.timed('quest index after script save', () => questRoutes.scriptChanged(key));
  guideChanged();
  ctx.itemSourceCache = null;
  ctx.rewardCache = null;
  console.log(
    `[god] ${staff.name ?? staff.user} (${route === 'script-revert' ? 'Revert' : 'Change'} Script) ${key}`,
  );
  const exists = scriptRuntime.rows.has(key);
  return json(200, {
    ok: true,
    name: key,
    exists,
    edited: edit !== undefined,
    original: originalScripts.has(key),
    source: exists ? scriptSource(key) : '',
    message:
      route === 'script-revert'
        ? exists
          ? 'Reverted to the original script.'
          : 'Script removed.'
        : !exists
          ? 'Script deleted.'
          : 'Script saved. It runs from now on.',
  });
}

// GET flags: the 256 world flags with the scripts that read and set each.
function getFlags(ctx, {json, staff}) {
  const {combatEngine, scriptRuntime} = ctx;
  const reads = {},
    writes = {},
    computed = [];
  for (const [name, row] of scriptRuntime.rows) {
    const source = row.source ?? '';
    let dynamic = false;
    for (const [re, into] of [
      [/\bGetFlag\s*\(\s*([^),]*)\)/gi, reads],
      [/\bSetFlag\s*\(\s*([^,)]*),/gi, writes],
    ])
      for (const m of source.matchAll(re)) {
        const a = m[1].trim();
        if (/^\d+$/.test(a) && Number(a) <= 255) (into[a] ??= new Set()).add(name);
        else dynamic = true;
      }
    if (dynamic) computed.push(name);
  }
  const sets = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].sort()]));
  return json(200, {
    flags: Array.from({length: 256}, (_, i) => combatEngine.scriptFlags?.[i] ?? 0),
    reads: sets(reads),
    writes: sets(writes),
    computed: computed.sort(),
    editable: (staff.access ?? 0) >= 2,
  });
}

// POST flag-set: change a world flag (access 2).
function setFlag(ctx, {data, json, staff}) {
  const {combatEngine, saveWorldNow} = ctx;
  if ((staff.access ?? 0) < 2)
    throw new HttpError(403, 'Editing world flags needs access level 2 (God) or higher.');
  if (
    Object.keys(data).some(k => !['sessionId', 'index', 'value'].includes(k)) ||
    !Number.isInteger(data.index) ||
    data.index < 0 ||
    data.index > 255 ||
    !Number.isInteger(data.value) ||
    data.value < -2147483648 ||
    data.value > 2147483647
  )
    throw new HttpError(
      400,
      'World flags are numbered 0–255 and hold a whole number (−2147483648 to 2147483647).',
    );
  const before = combatEngine.scriptFlags[data.index] ?? 0;
  if (data.value === 0) delete combatEngine.scriptFlags[data.index];
  else combatEngine.scriptFlags[data.index] = data.value;
  saveWorldNow();
  console.log(`[god] ${staff.name ?? staff.user} (Set World Flag) ${data.index}: ${before} -> ${data.value}`);
  return json(200, {
    ok: true,
    index: data.index,
    value: data.value,
    message: `World flag ${data.index} is now ${data.value}.`,
  });
}

// POST world-save / world-revert: the world options (access 3).
function saveOrRevertWorld(ctx, {data, json, route, staff}) {
  const {contentEdits, inventoryEngine, saveWorldOptions, worldDefaults, worldOptions} = ctx;
  if ((staff.access ?? 0) < 3)
    throw new HttpError(403, 'Changing the world options needs access level 3 or higher.');
  let next;
  if (route === 'world-revert') next = structuredClone(worldDefaults);
  else {
    if (Object.keys(data).some(k => !['sessionId', 'options'].includes(k)))
      throw new HttpError(400, 'Send the full options object.');
    const r = validateWorldOptions(data.options, {objects: inventoryEngine.objects});
    if (!r.ok)
      return json(400, {
        error: `${r.errors.length} problem(s): the options were not saved.`,
        errors: r.errors,
      });
    next = r.options;
  }
  saveWorldOptions(next);
  console.log(
    `[god] ${staff.name ?? staff.user} (${route === 'world-revert' ? 'Revert' : 'Change'} Server Options)`,
  );
  return json(200, {
    ok: true,
    options: worldOptions,
    edited: Object.keys(contentEdits.world),
    message:
      route === 'world-revert'
        ? 'World options are back to the original values.'
        : 'World options saved and applied.',
  });
}

// POST new: a new content record.
function newRecord(ctx, {data, json}) {
  const {contentEdits, contentList, maps, quests} = ctx;
  if (!KINDS.includes(data.kind)) throw new HttpError(400, 'Unknown content kind.');
  if (data.kind === 'maps') {
    const id = Array.from({length: 3000}, (_, i) => i + 1).find(
      n => !maps.stored(n) && maps.valid(n) && contentEdits.maps[n]?.deleted !== true,
    );
    // (every number taken: a blank map with no number was made, and its save failed later)
    if (id === undefined) throw new HttpError(409, 'Every map number (1-3000) is in use: delete one first.');
    return json(200, {record: blankWorldMap(id)});
  }
  if (data.kind === 'quests')
    return json(200, {record: blankQuest(Math.max(0, ...quests.map(q => q.id)) + 1)});
  const list = contentList(data.kind),
    key = data.kind === 'magic' || data.kind === 'prefix' || data.kind === 'suffix' ? 'Number' : 'id';
  const id = Math.max(0, ...list.map(r => r[key])) + 1;
  return json(200, {record: blankLike(list[0], {[key]: id})});
}

// POST save: a content record (maps: the changed blocks).
function saveRecord(ctx, {canEdit, data, json, staff}) {
  const {busy, saveContent} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'kind', 'id', 'record'].includes(k)) ||
    !KINDS.includes(data.kind) ||
    !Number.isInteger(data.id) ||
    data.id < 1 ||
    data.id > 65535
  )
    throw new HttpError(400, 'Invalid save request.');
  canEdit(data.kind);
  let saved;
  try {
    saved = saveContent(data.kind, data.id, data.record);
  } catch (error) {
    if (error.invalid) throw new HttpError(400, error.message);
    throw error;
  }
  const {record, applied} = saved;
  console.log(`Inspector: ${staff.name ?? staff.user} saved ${data.kind} ${data.id}`);
  busy(`after saving ${data.kind} ${data.id}`);
  return json(200, {
    ok: true,
    record: data.kind === 'maps' ? {...record, chunks: undefined} : record,
    applied,
    message:
      applied === 'live'
        ? 'Saved and applied to the live world.'
        : 'Saved. Takes effect when the server restarts.',
  });
}

// POST delete: a content record (deleted records can be restored).
function deleteRecord(ctx, {canEdit, data, json, staff}) {
  const {
    applyContent,
    contentEdits,
    contentStore,
    index,
    mapVersions,
    maps,
    npcCatalog,
    originalRecord,
    saveContent,
  } = ctx;
  const id = data.id;
  if (Object.keys(data).some(k => !['sessionId', 'kind', 'id'].includes(k)))
    throw new HttpError(400, 'Invalid delete request.');
  canEdit(data.kind);
  // An NPC: its definition goes, and every map's placements of it (saved as map edits).
  if (data.kind === 'npcs') {
    const def = npcCatalog.npcs.find(n => n.id === id);
    if (!Number.isInteger(id) || !def) throw new HttpError(400, 'No such NPC.');
    const placed = [...maps].filter(([, m]) => (m.npcs ?? []).some(n => n.npc === id)).map(([mid]) => mid);
    for (const mid of placed) {
      const r = packMap(maps.get(mid));
      saveContent('maps', mid, {...r, npcs: (r.npcs ?? []).filter(n => n.npc !== id), chunks: []});
    }
    const before = contentEdits.npcs[id];
    contentEdits.npcs[id] = {deleted: true, name: def.name ?? ''};
    try {
      contentStore.save();
    } catch (error) {
      if (before === undefined) delete contentEdits.npcs[id];
      else contentEdits.npcs[id] = before;
      throw error;
    }
    applyContent('npcs', id, null);
    if (ctx.liveRuntime) {
      ctx.liveRuntime.revision++;
      ctx.liveRuntime.publish();
    }
    console.log(
      `Inspector: ${staff.name ?? staff.user} deleted NPC ${id} (${def.name})${placed.length ? `, placed on map(s) ${placed.join(', ')}` : ''}`,
    );
    return json(200, {
      ok: true,
      message: `NPC ${id} (${def.name}) deleted${placed.length ? `, and taken off map${placed.length > 1 ? 's' : ''} ${placed.join(', ')}` : ''}.`,
    });
  }
  if (data.kind !== 'maps' || !Number.isInteger(id) || !maps.stored(id))
    throw new HttpError(400, 'Only a saved map can be deleted.');
  if (!originalRecord('maps', id))
    throw new HttpError(400, 'This map was made in the inspector: use Delete (revert) to remove it.');
  const name = maps.get(id).name ?? '',
    before = contentEdits.maps[id];
  contentEdits.maps[id] = {deleted: true, name};
  try {
    contentStore.save();
  } catch (error) {
    if (before === undefined) delete contentEdits.maps[id];
    else contentEdits.maps[id] = before;
    throw error;
  }
  maps.delete(id);
  const at = index.findIndex(e => e.id === id);
  if (at >= 0) index.splice(at, 1);
  mapVersions.delete(id);
  forgetMapInGuides(ctx, id);
  if (ctx.liveRuntime) {
    ctx.liveRuntime.revision++;
    ctx.liveRuntime.publish();
  }
  console.log(`Inspector: ${staff.name ?? staff.user} deleted map ${id} (${name})`);
  return json(200, {
    ok: true,
    message: `Map ${id} deleted; its number is blank. Revert it to bring the original back.`,
  });
}

// A map is gone (deleted, or one made here reverted): its ways, key sources and quest ends leave
// the route index, and the guides that used it (or sent players there for a key) are made again.
function forgetMapInGuides(ctx, id) {
  ctx.questRoutes.index(id);
  ctx.guideChanged(id);
  ctx.itemSourceCache = null;
}

// POST revert: a record back to the original.
function revertRecord(ctx, {canEdit, data, json}) {
  const {applyContent, contentEdits, contentStore, index, mapVersions, maps, originalRecord} = ctx;
  if (KINDS.includes(data.kind)) canEdit(data.kind);
  if (
    !KINDS.includes(data.kind) ||
    !Number.isInteger(data.id) ||
    !Object.hasOwn(contentEdits[data.kind], String(data.id))
  )
    throw new HttpError(400, 'That record has no edits to revert.');
  const before = contentEdits[data.kind][data.id];
  delete contentEdits[data.kind][data.id];
  try {
    contentStore.save();
  } catch (error) {
    contentEdits[data.kind][data.id] = before;
    throw error;
  }
  const original = originalRecord(data.kind, data.id);
  let applied = original ? applyContent(data.kind, data.id, original) : 'restart';
  // A quest made in the inspector has no original: reverting deletes it.
  if (!original && data.kind === 'quests') applied = applyContent('quests', data.id, null);
  // A map made in the inspector has no original: its number becomes a blank map again.
  if (!original && data.kind === 'maps') {
    maps.delete(data.id);
    const at = index.findIndex(e => e.id === data.id);
    if (at >= 0) index.splice(at, 1);
    mapVersions.delete(data.id);
    forgetMapInGuides(ctx, data.id);
    if (ctx.liveRuntime) {
      ctx.liveRuntime.revision++;
      ctx.liveRuntime.publish();
    }
    applied = 'live';
  }
  return json(200, {
    ok: true,
    record: data.kind === 'maps' && original ? {...original, chunks: undefined} : original,
    applied,
    message:
      'Reverted to the original data.' +
      (applied === 'live' ? '' : ' Takes effect when the server restarts.'),
  });
}

// GET map-fixes: the proposals for the maps as they are now (worked out again after a map edit).
function getMapFixes(ctx, {json}) {
  const {perf} = ctx;
  if (ctx.mapFixes?.at !== ctx.mapEdits)
    ctx.mapFixes = {at: ctx.mapEdits, proposals: perf.timed('map fixes scan', () => mapFixScan(ctx))};
  return json(200, {proposals: ctx.mapFixes.proposals});
}

// The scan runs in the game's own thread: the whole of it (learning from every map, then looking at
// each) took about 5 s, and ran again after every fix applied - the game stood still meanwhile. What
// it learns is kept (for six hours: one map's edit hardly moves it), and so is each map's result;
// after an edit only the maps edited are looked at again (an edit replaces the map object).
function mapFixScan(ctx) {
  const {maps} = ctx,
    cache = (ctx.mapFixCache ??= {learned: null, learnedAt: 0, perMap: new Map(), objects: new Map()});
  if (!cache.learned || Date.now() - cache.learnedAt > 6 * 3600000) {
    cache.learned = learnWorld(maps);
    cache.learnedAt = Date.now();
    cache.perMap.clear();
    cache.objects.clear();
  }
  for (const id of [...cache.objects.keys()])
    if (!maps.has(id)) {
      cache.objects.delete(id);
      cache.perMap.delete(id);
    }
  const changed = new Set([...maps].filter(([id, m]) => cache.objects.get(id) !== m).map(([id]) => id));
  if (changed.size) {
    const found = scanMaps(maps, {only: changed, learned: cache.learned});
    for (const id of changed) {
      cache.perMap.set(
        id,
        found.filter(p => p.map === id),
      );
      cache.objects.set(id, maps.get(id));
    }
  }
  return sortProposals([...cache.perMap.values()].flat());
}

// POST map-fixes {key}: make one proposal's changes, if its tiles are still as scanned.
function applyMapFix(ctx, {canEdit, data, json, staff}) {
  const {maps, saveContent} = ctx;
  canEdit('maps');
  if (Object.keys(data).some(k => !['sessionId', 'key'].includes(k)) || typeof data.key !== 'string')
    throw new HttpError(400, 'Invalid map fix request.');
  const proposal = (ctx.mapFixes?.at === ctx.mapEdits ? ctx.mapFixes.proposals : mapFixScan(ctx)).find(
    p => p.key === data.key,
  );
  if (!proposal)
    throw new HttpError(409, 'That fix is no longer proposed (the map changed). Reload the list.');
  if (!proposal.fixable) throw new HttpError(400, 'This one is reported only: it needs reshaping by hand.');
  const next = applyProposal(maps.get(proposal.map), proposal);
  if (!next) throw new HttpError(409, 'The map changed since this was proposed. Reload the list.');
  const {applied} = saveContent('maps', proposal.map, packMap(next));
  console.log(
    `Inspector: ${staff.name ?? staff.user} applied map fix ${proposal.key} (${proposal.tiles.length} tiles)`,
  );
  return json(200, {
    ok: true,
    applied,
    message: `Fixed ${proposal.tiles.length} tile${proposal.tiles.length === 1 ? '' : 's'} on map ${proposal.map}.`,
  });
}
