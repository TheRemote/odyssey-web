# Batch07 source contracts (compiler + server evidence)

## Recovery native bindings (actual checkout line citations)

- Unchanged `getobj407`: HasObj(Player,407)+Value>5 only emits GREY warning;
  over-cap branch never assigns Stop, hence default LONG0 continues. Adapter
  must pass Value as Main's second argument, not leave Parameter1 at0.
- Unchanged `useobj56`: For Slot=1 To20; GetPlayerInvObject(Player,Slot)=56
  then SetItemSuffix(Player,Slot,0). Level50/254 branch is commented out.
- DirectXClient/mbsc.inc:1-6 string signatures (StrCat STRING, StrCmp LONG,
  Str LONG->STRING, InStr STRING,STRING->LONG); Server/modScript.bas:617-628
  CStr signed decimal, ordered concatenation, UCase equality VB Boolean-1/0,
  1-based InStr (0 absent, empty haystack0). Server handler name GetInStr is
  exported as InStr, not GetInStr. ANSI locale beyond ASCII remains explicit
  error for case folding; no invented Unicode equivalence.
- mbsc.inc:19-20,:32 X/Y/Direction LONG getters; modScript.bas:807-825 reads
  Player(Index).D/X/Y. Port state direction/x/y is authoritative; foreign
  player/missing/malformed context errors rather than simulated multiplayer.
- mbsc.inc:29 GetPlayerInvObject(Player LONG,InvIndex LONG)->LONG;
  modScript.bas:737-741 returns Inv(slot).Object for1..20, otherwise0.
  EquippedObject is separate in original: port equipped entries are excluded.
- mbsc.inc:164 SetItemSuffix(Index LONG,Slot LONG,Suffix LONG), SUB;
  modScript.bas:1249-1260: playing player, slot1..20, nonempty Inv, types
  1/2/3/4/7/8/10 only; assign ItemSuffix then publish new inventory (opcode17).
  Server/modArrays.bas:64-66 ItemSuffix Byte (inventory structure).
  Port mutates the real item and its next authoritative snapshot, not a fake
  network event. Nonzero suffix requires supported real Affixes effects;
  unknown modifiers/types7/10 effects stay explicit errors, Byte overflow
  errors rather than wraps. Empty/invalid/equipped slots and other object
  types are original conditional no-change paths, not blanket success stubs.
- Usage ranking recovery: filter coverage natives status unsupported, descending
  scripts.length. Highest deferred: PlayerWarp1237 (map lifecycle context),
  GetPlayerUser842 (account identity), OpenDoor445 (door state ownership),
  flags398/372 (missing persisted schema). Selected: StrCmp972, Direction356,
  StrCat226, X184/Y184, Str144, InvObject64, SetItemSuffix35, InStr (exact
  count4; rank85). Full original126-entry ranking retained privately at
  .private/batch07/native-ranking.json. No new persisted fields.
- tests/scripting/natives/strings-position-inventory.test.mjs:5 test groups, initial5 failures in
  qa/history/scripting-semantics-hooks/red-natives.log;224/224 combined GREEN, maps2/2. Direct unchanged
  source execution proves dependency bindings before retiring fallback.
- FunctionTable provenance: modScript.bas:1909-1910 StrCat/StrCmp slots1/2,
  :1938 InvObject27, :2000 GetInStr70, :2063 SetItemSuffix127.
  DirectXClient/modProcess.bas:504-512 consumes opcode17: bag slot, object u16,
  value u32, prefix/suffix bytes. Web inventory snapshot carries the same
  authoritative suffix/value fields; no fake socket packet or host native call.

Read-only sources: MBSC compiler `/home/james/Downloads/mbsc_source/MBSC/`
(never executed), original server `/home/james/Downloads/OdysseyClassic-master`
(read-only). All citations file:line.

## Operator semantics (Definitions.cpp unless noted)

- Precedence is the operator registration order in `Initialize`:
  `oOperators` is a `ClassCollection` (collectn.hpp:15-44) whose `Add`
  appends to the TAIL (collectn.hpp:240-259); `ProcessExpression`
  (Compiler.cpp:1307-1372) walks `MoveFirst..MoveNext` and the FIRST
  operator whose mask matches wins the split. `MatchOperatorMask`
  (Compiler.cpp:1547-1650) scans right-to-left, so the split point is the
  RIGHTMOST occurrence (outside quotes/parens). Therefore every operator is
  in its own precedence tier, registration order = loosest first:
  1 `&`/`AND` (1922) 2 `|`/`OR` (1927) 3 `$` XOR (1933) 4 `<>`/`><` (1938)
  5 `=>`/`>=` (1943) 6 `=<`/`<=` (1948) 7 `=` (1953) 8 `<` (1958)
  9 `>` (1963) 10 `+` (1968/1940-1955 string overloads) 11 `-` (1973)
  12 `*` (1978) 13 `/` (1983) 14 `^` (1988) 15 `%` (1993) 16 unary `NOT`/`!`
  (1991) 17 unary `-` (1996).
  Consequences (differ from Basic): `&` binds LOOSER than `|`; `a - b + c - d`
  splits at the rightmost `+` => (a-b)+(c-d); relational tiers are distinct
  (`2 = 1 <> 3` => (2=1)<>3); `%` binds tighter than `/`, `*`, `+`.
- The `XOR` keyword is NOT an operator template (only `~$~`, 1933); it is not
  in the keyword list (2052-2084) either, so `a XOR b` is not a valid
  expression in the original.
- There is NO `\\` operator, NO unary `+` template (only `NOT ~`, `!~`, `-~`).
  `;` and `'` both open comments in expressions (Compiler.cpp:1455-1460,
  Trim); corpus has 0 `;` outside strings.
- Evaluation order: `ProcessBinaryOperator` (Compiler.cpp:1845-1930) processes
  Parameter[1] (RIGHT operand) FIRST, then Parameter[0]; constant folding via
  ExecuteC only when both operands are compile-time numeric constants
  (Compiler.cpp:1890-1899, atol). Operand types must be identical
  (Compiler.cpp:1869) — no LONG/STRING coercion in binary ops.
- Call args: `CallFunction` (Compiler.cpp:2470-2519) loops
  `for (i = ParameterCount-1; i >= 0; i--)` processing+PUSHing — args
  evaluate RIGHT-TO-LEFT. Arg type must match param type exactly
  (Compiler.cpp:2494, 2509-2514).
- LONG arithmetic (32-bit two's complement, wraps — no traps):
  `+` ADD EAX (168), `-` SUB EAX / SUB;NEG for R2 (192-199), `*` IMUL EAX
  low-32 (208), `&` AND EAX (15), `|` OR EAX (25), `$` XOR EAX (35),
  unary NOT `NOT EAX` (287-295), unary NEG `NEG EAX` (297-305).
- Division: CDQ + IDIV (211-243). Constant 0 divisor => compile error
  eDIVIDEBYZERO (219); runtime 0 divisor => #DE; INT_MIN / -1 => #DE
  (overflow). Quotient truncates toward zero.
- Modulus: `XOR EDX,EDX` + IDIV (262-283) — NOT CDQ. Remainder takes the
  dividend's sign; INT_MIN % -1 = 0 (no trap, EDX zeroed); 0 divisor => #DE.
  JS `a % b` on 32-bit ints reproduces this exactly.
- Comparisons: signed CMP + JG/JL/JE/JNE/JGE/JLE; true = -1 (MOV EAX,-1),
  false = 0 (XOR EAX,EAX) (38-159). If/While conditions: TEST EAX,EAX / JNZ
  (1185-1189, 1379-1383) — any nonzero is true.
- `^` exponent: constant/constant => (int)pow (245-248); ANY non-constant
  operand => compile error "non-constant exponent operator not yet available"
  (250-260).
- Strings are 4-byte pointers (BSTRs at the server boundary):
  EqualOperatorStringR/NotEqualOperatorStringR PUSH both pointers and call
  external STRCMP (56-61, 81-87; `<>` adds NOT EAX); AdditionOperatorStringR1
  PUSHes right then left (PUSH EAX last is the SECOND arg for cdecl) and
  calls STRCAT (171-183). String literal => `LEA EAX,[ESI+stringN]`
  (Compiler.cpp:~1459, string table DD len-2 + bytes, Compiler.cpp:654-661).
- Server string natives (Server/modScript.bas, FunctionTable 616-631):
  StrCmp = `UCase$(StrConv(a,vbUnicode)) = UCase$(StrConv(b,vbUnicode))`
  (621-623) — CASE-INSENSITIVE equality, VB Boolean (-1/0);
  StrCat = `NewString(StrConv(a) + StrConv(b))` (616-618) — plain
  concatenation; Str = `NewString(CStr(Value))` (961-963) — signed decimal;
  GetInStr = `InStr(UCase$(a), UCase$(b))` (985-987) — 1-based, 0 if absent.
- String values at the native boundary are BSTRs: NewString =
  SysAllocStringByteLen (modScript.bas:96-105), freed per script run
  (860-872). VB6 marshals a NULL BSTR as "", so an uninitialized STRING
  local (4-byte local zeroed to 0, Token.cpp:367-374) behaves as ""
  in all server natives.

## Statements

- Dim: `DIM ~` (2004); locals Added with NeedsInit=1 (726-876); 4-byte locals
  (LONG and STRING pointers) zeroed XOR EAX/MOV (Token.cpp:367-374), wider
  locals zeroed via CallZeroMemory (Token.cpp:380-397).
- CONST: `CONST ~ = ~` (2006) + `CONSTANT ~ = ~` (2005); value must be an
  IsNumber literal (Compiler.cpp:1514-1530: digits plus '-'), converted with
  atol (Definitions.cpp:878-890). No expressions, no hex, no strings.
  ConstantStatement -> AddConstant -> AddToken (Compiler.cpp:253-266, 222-236);
  no duplicate rejection — token lists keep both, first found wins on lookup.
- FOR: only `FOR ~=~ TO ~` (2021); the STEP variant is COMMENTED OUT (2020) —
  `FOR ... STEP ...` is a compile error in the original. Counter must be a
  variable (991-994, 1123-1128); start evaluated ONCE (1001-1039); loop head
  `forN:` (1042); NEXT code (1053-1120): re-evaluate END expression EVERY
  iteration, `INC DWORD counter` (1101, +1 wrap), CMP counter,end, `JG exitfor`
  (1117) => continue while counter <= end (signed). `NEXT` and `NEXT ~`
  (2023-2024): the variable in NEXT ~ is IGNORED (1149-1153) — no mismatch
  check. `EXIT FOR` jumps to the innermost FOR's exit label (1143-1147,
  code-stack top, 994-996).
- WHILE: `WHILE ~` (2032) / WEND (2033): condition at loop head, re-evaluated
  each pass, TEST/JNZ (1344-1393). EXIT WHILE -> innermost WHILE head
  (Wend 1389-1394; exitwhile label 1381).
- IF: `IF ~ THEN ~ ELSE ~` (2026-2028); TEST/JNZ (1155-1274); ELSE/END IF via
  code stack (1276+, 1319+).
- SELECT CASE: 1399-1509 (preamble EAX model — established batch06, keep).
- LET / bare assign: `LET ~=~` (2041) and `~=~` (2045) -> LetStatement
  (1523-1622): RHS processed FIRST (1526), LHS must be a variable
  (1546-1595), exact type match else "cannot convert type 'X' to type 'Y'"
  (1611-1619).
- GOTO: `GOTO ~` (2039) -> GotoStatement (1787-1808): GetLocalToken(label)
  must exist as tLABEL in the CURRENT function else eINVALIDLABEL (1806);
  emits LEA EAX,[ESI+l_<label>@<func>]; JMP EAX. Labels: `~:` (2047) ->
  LabelStatement (1810-1819) — function-local naming l_<name>@<funcname>.
  Jumps are plain byte offsets: a GOTO may enter/leave IF/WHILE/FOR bodies
  without re-evaluating enclosing conditions; no stack unwinding.
- EXIT SUB / EXIT FUNCTION (2017-2018, 673-693): jump to procedure end.
- Procedure bodies are separate functions; GOTO cannot cross function
  boundaries (GetLocalToken is local).

## Corpus census (2826 unchanged sources, .private/batch06/corpus.json)

- `/` 73 files; `%` only MINUTETIMER (5 lines, positive operands);
  `&` 193 (logical-AND idiom between comparisons); `|` 289 (logical-OR);
  `NOT` keyword 2 files (duelhelp, mapsay554); `GOTO` 46 lines / labels 41
  (~12 files: getobj272/342/405/415-418, nisfight2, warpitems, stakewarp, ...);
  `CONST` 0; `MOD` keyword 0 (only a comment); `AND` keyword 0 (comment only);
  `OR` keyword 0; `$`/`!`/`^`-as-op 0 (one `^` inside a string, devil);
  backslash 0; unary `+` 0 (all 7 hits are binary); `;` comments 0;
  `&H` hex 0; `FOR...STEP` 0; `NEXT <var>` 571, bare NEXT 0;
  string+string `+` 0 lines; string comparisons 37 lines, all via native
  StrCmp/strcmp calls (COMMAND3, GUILDBOARDPAGE, GUILDBOARDVIEW, market).
- Precedence-discriminating fixtures (compiler result, left-assoc alternative):
  `5 - 3 + 2 - 1` => 4 (left-assoc: 3); `2 = 1 <> 3` => -1 (left-assoc: 0);
  `1 | 0 & 0` => (1|0)&0 = 0 (Basic-order: 1).
