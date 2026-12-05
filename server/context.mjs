// How the server's modules (server/*.mjs) reach its shared state and services.
//
// createServer (server.mjs) fills one object, ctx, as its start-up runs: the options first, then
// each module's API (setupX(ctx) returns it) and the values made along the way, in order. A module
// keeps ctx and reads what it needs from it when it needs it, so it sees values made later too.

// A route module's answer when the request is not one of its routes (the server tries the next).
export const NEXT = Symbol('next route');
