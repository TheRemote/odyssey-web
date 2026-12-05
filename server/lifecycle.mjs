// Starting and stopping: the world ticks start when the server listens; a stop saves everything
// (the save journal folded in, settings, reports, guides, the world).

// Called once by createServer (server.mjs).
export function setupLifecycle(ctx) {
  const {
    contentStore,
    flushLazySave,
    guideWriter,
    perf,
    prefs,
    reports,
    saveWorldNow,
    server,
    store,
    warmGuides,
    warmQuestGuides,
    writeWholeSave,
  } = ctx;
  {
    const close = server.close.bind(server);
    server.close = (...args) => {
      flushLazySave();
      // The journal folded into the base on a clean stop (a quick start, and a complete base file).
      try {
        if (store.records > 0) writeWholeSave();
      } catch (error) {
        console.error('Could not write the whole save:', error.message);
      }
      // Settings and reports changed in the last moments (their writes wait a second or two).
      prefs.flushSync();
      try {
        reports.flushSync();
      } catch (error) {
        console.error('Could not save reports:', error.message);
      }

      ctx.liveRuntime.stop();
      perf.stop();
      try {
        contentStore.flush();
        contentStore.background = false;
      } catch (error) {
        console.error('Could not save content edits:', error.message);
      }
      return close(...args);
    };
    server.on('listening', () => {
      contentStore.background = true;
      ctx.liveRuntime.start();
      if (warmQuestGuides) setTimeout(warmGuides, 3000).unref?.();
    });
    server.on('close', () => {
      ctx.liveRuntime.stop();
      try {
        guideWriter.flushSync();
      } catch (error) {
        console.error('Could not save the quest guides:', error.message);
      }
    });
    if (ctx.worldSaveInterval) {
      server.on('close', () => {
        if (ctx.worldSaveInterval) {
          clearInterval(ctx.worldSaveInterval);
          perf.stop();
          ctx.worldSaveInterval = null;
          saveWorldNow();
        }
      });
    }
  }
}
