// Calls into higher parts of the client from lower ones. The client's modules are layered (each
// imports only from those below it; app.mjs is the top); where a lower part has to call a
// higher one (redraw after loading art, open a window from a chat line), the higher part puts
// the function here when it loads and the lower part calls calls.<name>(...).
export const calls = {};
