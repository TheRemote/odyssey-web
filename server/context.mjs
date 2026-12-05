// How the server's modules (server/*.mjs) reach createServer's state.
//
// createServer (server.mjs) owns the game's state as its own variables; each module receives
// `ctx`, an object whose properties read those variables when used (so a module set up early
// still sees a value made later), and for the few reassigned ones (`let`) also write them.

// spec: {name: () => value} or {name: [() => value, v => (value = v)]}.
export function bindings(spec) {
  const ctx = {};
  for (const [name, accessors] of Object.entries(spec)) {
    const [get, set] = Array.isArray(accessors) ? accessors : [accessors];
    Object.defineProperty(ctx, name, {get, set, enumerable: true});
  }
  return ctx;
}

// A route module's answer when the request is not one of its routes (the server tries the next).
export const NEXT = Symbol('next route');
