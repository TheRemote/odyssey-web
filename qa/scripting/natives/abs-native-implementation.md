# Abs native implementation — foreground task

Implemented original include Abs(Value LONG)->LONG slot58 (DirectXClient/mbsc.inc:10), FunctionTable58 -> GetAbs (Server/modScript.bas:1984), handler GetAbs=Abs(Value) (:199-201). Real signed magnitude,0 preserved, LONG_MIN explicit overflow since positive2147483648 is not representable by LONG. No identity/map/state fabrication; pure native needs no player capability.

TDD: tests/scripting/natives/abs.test.mjs initially2/2 failing Unsupported native Abs after correcting test-only parameter fixture; real RED log scratch/abs-native-red.log. Added minimal production binding game/script-runtime.mjs;2/2 GREEN. Covers0,+/-1,+/-2147483647 and LONG_MIN after successful staged TakeObj, proving alias-safe inventory rollback. Synthetic fixtures excluded from original-source behavior counts.

Fresh full245/245 Node;2/2 maps; audit2826 parsed0 diagnostics31/145 bindings114 unsupported. Abs referenced by34 corpus sources, but those scripts still have other unsupported dependencies: no claim34 newly executable scripts. Original execution unchanged25 scenarios12 sources2814 not behavior-verified. Regenerated existing audit/exercise summaries using project tools. Logs scratch/abs-native-full.log and abs-native-maps.log. No main process/save changes or background execution/rollout.
