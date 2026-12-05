# Roadmap

What is still missing or known to differ from the original, and what is planned next. For
what works today see the README's "Current state". The pass-by-pass work notes that used to
be kept here are in git history (this file before 2026-12-05).

## Known gaps

- **Scripts:** every original script runs without an error in a live context (see the
  README's "Scripting status"), but behaviour is verified only where a feature has tests.
- **Mail:** password-reset emails need a working mail relay on the host; the AWS host blocks
  outgoing port 25 until Amazon lifts the limit.
- **Music** is rendered with FluidSynth from Windows' `gm.dls`: close to, not identical with,
  the original's playback.
- **Not ported by design:** the original's anti-cheat and spying commands, its secret admin
  commands, and the cooking, smithing and enchanting skills (they did nothing).
- **Ancient Battlegrounds** guardians are not offered as a world event yet.

## Next

- Predict script tiles on the client (a step onto one currently waits for the server).
- Decide whether the Calindori and Roaring Rock / Frost Crags zones should stay Indoors.
- Continuous integration: run `npm run check` (formatting and tests) on every push.

## Data and saves

Save formats changed on 2026-12-05 (case-sensitive password hashes, the save journal,
per-character settings files). Rolling the server back to older code needs a clean stop
first (the journal is folded into the save) and the older code's password-hash check
widened; see the README's "Saves and privacy".
