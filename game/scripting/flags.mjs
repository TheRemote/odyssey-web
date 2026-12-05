// Optional sparse original flags; no initialization on reads, no host-global state.
export function validFlags(value, max) {
  if (value === undefined) return true;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return false;
  const keys = Object.keys(value);
  return (
    keys.length <= max + 1 &&
    keys.every(
      k =>
        /^(0|[1-9]\d*)$/.test(k) &&
        Number(k) <= max &&
        Number.isInteger(value[k]) &&
        value[k] >= 0 &&
        value[k] <= 2147483647,
    )
  );
}
// Player.Flag(0–1000); World.Flag lives on the live world (SourceCombat.scriptFlags).
export const validateScriptFlags = s => !!s && validFlags(s.flags, 1000);
