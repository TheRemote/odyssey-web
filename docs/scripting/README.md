# Scripting

The game's behaviour is largely in the original server's 2,826 scripts (a BASIC dialect:
`Sub Main(Player As Long)`, `If … Then`, `For`, `Select Case`, `GoTo`, string and integer
functions, and about 150 game functions such as `PlayerWarp`, `GiveObj`, `SpawnMonster`).
They are kept unchanged (`data/game/scripts.json`), apart from the world merge renaming map
positions to world coordinates (see [the world merge](../world-merge.md)).

## How they run

- `game/scripting/language.mjs` lexes and parses the dialect; `runtime.mjs` interprets it
  (the original's VB6 integer semantics: 32-bit Long overflow, CInt rounding, string rules).
- `natives.mjs` (and `game/combat/combat.mjs` for live-world ones) provides the game
  functions, working on the live world's state.
- `check.mjs` is the inspector's checker: syntax, a `Main`, declared variables, known
  functions with the right number of arguments, and `GoTo` labels, before any save.
- Scripts run on the server inside the interpreter only: they have no access to files,
  processes, the network or other accounts' credentials, and each run has a budget (20,000
  instructions, 32 nested calls, 1 MB of memory) that stops a runaway loop. A script error stops that script (logged for staff), never the server.

## How they are checked

- `node tools/script_coverage.mjs` runs every script in a live game context (several player
  states with `--deep`): today the 2,719 scripts that are not monster scripts all run without
  an error; the 107 monster scripts are run by the monster test suites.
- Running without an error does not prove a script does exactly what it did in the original:
  behaviour is checked feature by feature in `tests/` (quests, items, spells, doors, guilds,
  …), against the original server's source where it matters.
