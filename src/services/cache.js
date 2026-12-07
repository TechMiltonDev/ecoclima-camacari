// Cache em memória por instância (útil entre invocações "quentes" no serverless).
const store = new Map();
const MAX = 60;

function get(key) {
  const e = store.get(key);
  if (!e) return undefined;
  if (e.exp < Date.now()) { store.delete(key); return undefined; }
  return e.val;
}

function set(key, val, ttlMs) {
  if (store.size >= MAX) store.delete(store.keys().next().value);
  store.set(key, { val, exp: Date.now() + ttlMs });
  return val;
}

async function memo(key, ttlMs, fn) {
  const hit = get(key);
  if (hit !== undefined) return hit;
  return set(key, await fn(), ttlMs);
}

module.exports = { get, set, memo };
