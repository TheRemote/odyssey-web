// Calls into higher parts of public/inspector/ from lower ones. Its modules are layered (each imports
// only from those below it; inspector.mjs is the top); where a lower part has to call a higher one,
// the higher part puts the function here when it loads and the lower part calls calls.<name>(...).
export const calls = {};
