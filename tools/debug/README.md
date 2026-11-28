# Manual diagnostics

Run from the project root, for example:

```sh
node tools/debug/native-duplicate-bindings.mjs
```

These retained exploratory scripts are **not automated conformance tests** and
are intentionally outside `tests/`. Some print source/registry internals; keep
that output local. The stub heuristic is string matching only: it can misclassify
valid zero-return branches and miss unsupported behavior. Do not use it to claim
native or scripting completion. The division probe is a historical experiment,
not an authoritative definition of language semantics.

Use `npm test` and source-backed assertions in `tests/scripting/` for conformance.
All probes operate on synthetic contexts/local reads, not live player saves.
