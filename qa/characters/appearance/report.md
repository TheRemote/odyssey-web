# Original character appearance

## Delivered

Selected characters can choose **Male appearance** or **Female appearance** once
in **The traveler** panel. The server derives the original class sprite:
`Class*2+Gender-1`. All eight Knight/Mage/Rogue/Cleric combinations are tested.
The renderer uses the server-approved sprite with the existing original atlas,
walking/attack poses, draw order and feet offset.

Existing web characters keep the legacy sprite1 until an explicit choice. No
appearance defaults are written on load/read. Choice preserves class, stats,
XP/level, inventory/equipment, bank, collected objects and position. The original
creation-form selection is adapted as a one-time bridge for existing web saves,
not an unrestricted appearance editor or full account-creation port.

## Storage and authority

Optional top-level `gender` and `sprite` form a strict pair. Gender is0/1; the
stored sprite must equal the original base-class formula. Absent old fields are
accepted unchanged; malformed present, partial or mismatched pairs stop startup
without overwriting the file. Guild/admin/custom transformations are outside
this bounded schema and are not enabled live.

`POST /api/appearance` accepts only `sessionId` and `gender`. Arbitrary sprites,
class changes, forged fields and invalid gender values reject. Only living,
selected characters without a prior appearance may choose. Mutation is durable
and rolls back on commit failure; no gameplay resources or stats change.

## Source evidence

- Original form: `DirectXClient/frmNewCharacter.frm:37-58,418,498-503`.
- Authoritative creation: `Server/modProcess.bas:787-792`.
- Character packet: `DirectXClient/modProcess.bas:139-146`.
- Atlas/destination: `DirectXClient/modOdyssey.bas:1467-1478`.

See [detailed release source notes](../../maintenance/supported-release/source-notes.md).
Original sources/native binaries were not modified or executed.

## Tests and browser evidence

**432/432 JavaScript tests and 2/2 map tests pass**, including new engine, HTTP/
old-save, durable-failure, malformed-save and renderer/control regressions.
New tests were observed RED before implementing each engine/API/UI seam.

Candidate8092 resumed the genuinely earned candidate-only Mage and dagger.
A harness tab reset required private recovery of that candidate's own token
before the appearance check; this recovery is not called automatic resume.
No main token was used, and no class/level/item was edited into the save.

- Female Mage choice produced `{gender:1,sprite:4}` and atlas source row96.
- Class/stats, inventory/equipment and position were unchanged by selection.
- Choice controls disappeared, blocking a second selection.
- Actual left/right movement retained the new source row and appearance.
- Inspected candidate screenshot shows the original female Mage artwork.
- Actual process replacement **365185 → 365617**, then normal same-origin reload,
  matched the separately stored checkpoint and unchanged token with no rewrites.
  Appearance, position, stats and dagger survived; browser error list stayed empty.
- All19 original copied durable sessions stayed unchanged; only fresh candidate-
  owned QA sessions were added. A harness reset added an unused candidate session.

[JS log](javascript-green.log) · [map log](maps-green.log) · [choice](browser.json)
· [movement](movement.json) · [restart](restart.json)
· [candidate screenshot](female-mage-candidate.png)

## Deployment

Deployed on **8091**, main PID**365739**, after private non-overwriting save backup.
Health200 and served HTML/app/character/animation bytes matched the tested
candidate. Live save bytes were unchanged across the stopped/startup window;
no candidate save or token was installed into main. Main-side QA was read-only;
interactive behavior was verified on the isolated candidate.

[Rollout evidence](rollout.json). Candidate process is stopped after final checks.
