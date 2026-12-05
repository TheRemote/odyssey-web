// The server takes a session only in the X-Session-Id header (never in the address, which ends up
// in proxy logs). Tests may still write a path as '/api/x?sessionId=...&id=1': these split it.
const parts = route => {
  const u = new URL(route, 'http://local');
  const id = u.searchParams.get('sessionId');
  u.searchParams.delete('sessionId');
  return {path: u.pathname + u.search, id};
};
export const sessionPath = route => parts(route).path;
export const sessionHeaders = route => {
  const {id} = parts(route);
  return id === null ? {} : {'X-Session-Id': id};
};
