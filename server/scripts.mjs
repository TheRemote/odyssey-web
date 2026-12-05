// Content lists by kind, and the scripts: the originals, the inspector's edits applied over them,
// the checker's options.
import {createHash} from 'node:crypto';

// Called once by createServer (server.mjs).
export function setupScripts(ctx) {
  const self = {ctx};
  const {
    catalog,
    combatEngine,
    contentEdits,
    extendedCatalog,
    halls,
    monsterCatalog,
    npcCatalog,
    presentHooks,
    questRoutes,
    quests,
  } = ctx;
  // ---- Scripts (original EDITSCRIPT / opcode 59–60) -----------------------------
  // The live runtime's rows are what runs; staff edits overlay the original corpus.
  self.scriptRuntime = combatEngine.scripts.runtime;
  self.originalScripts = new Map([...self.scriptRuntime.rows].filter(([, row]) => !row.host));
  for (const [key, edit] of Object.entries(contentEdits.scripts)) applyScript(self, key, edit);
  // Quest routes read the scripts (CompleteQuest, script warps); a script edit re-reads them.
  questRoutes.setScripts(() => self.scriptRuntime.rows);
  return {
    applyScript: (key, edit) => applyScript(self, key, edit),
    contentKey: kind => contentKey(self, kind),
    contentList: kind => contentList(self, kind),
    originalScripts: self.originalScripts,
    scriptCheckOptions: () => scriptCheckOptions(self),
    scriptRuntime: self.scriptRuntime,
  };
}

function contentKey(self, kind) {
  return ['magic', 'prefix', 'suffix'].includes(kind) ? 'Number' : 'id';
}

function contentList(self, kind) {
  const {catalog, extendedCatalog, halls, monsterCatalog, npcCatalog, quests} = self.ctx;

  return {
    objects: catalog.objects,
    monsters: monsterCatalog.monsters,
    npcs: npcCatalog.npcs,
    magic: extendedCatalog.tables.Magic,
    prefix: extendedCatalog.tables.Prefix,
    suffix: extendedCatalog.tables.Suffix,
    halls,
    quests,
  }[kind];
}

function scriptCheckOptions(self) {
  return {
    natives: self.scriptRuntime.natives,
    constants: self.scriptRuntime.constants,
    available: new Set(self.scriptRuntime.registry.keys()),
  };
}

function applyScript(self, key, edit) {
  const {presentHooks} = self.ctx;

  self.scriptRuntime.asts.delete(key);
  if (edit && !edit.deleted) {
    self.scriptRuntime.rows.set(key, {
      name: edit.name,
      source: edit.source,
      sourceSha256: createHash('sha256').update(edit.source).digest('hex'),
      edited: true,
    });
    presentHooks.add(key);
    return;
  }
  const original = edit?.deleted ? null : self.originalScripts.get(key);
  if (original) {
    self.scriptRuntime.rows.set(key, original);
    presentHooks.add(key);
  } else {
    self.scriptRuntime.rows.delete(key);
    presentHooks.delete(key);
  }
}
