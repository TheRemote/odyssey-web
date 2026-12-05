// Shared state: values that several of these modules (public/inspector/*.mjs and
// inspector.mjs) change, as properties of one object (an imported variable can't be assigned).

export const ui = {};

// World options: the original server's "Odyssey Server Options" form (the Data row).
const worldView = {data: null, draft: null, dirty: false, errors: {}};

// The staff dashboard: who is online and where, recent script errors, deaths and valuable
// items picked up or dropped, and a backup button (refreshed every 5 seconds).
// Reports from players (player reports and bug reports): newest first, open ones by default;
// staff set each one's status and a note. The tab shows how many are open.
const reportView = {show: 'open', search: ''};

export {reportView, worldView};
