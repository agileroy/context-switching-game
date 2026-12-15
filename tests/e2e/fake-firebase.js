// Faux SDK Firebase (app, auth, database) pour tester le mode équipe sans réseau : même API que les modules
// https://www.gstatic.com/firebasejs/<v>/firebase-*.js, état partagé entre les onglets par localStorage.
// Chaque onglet a son identifiant (sessionStorage « fakefb-uid », réglable avant le chargement).
const G = (window.__fakefb ??= (() => {
  const KEY = 'fakefb-db';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
  const st = { data: load(), listeners: new Set(), disconnect: [], authCbs: new Set(), user: null };
  st.load = load;
  st.save = () => { try { localStorage.setItem(KEY, JSON.stringify(st.data)); } catch { /* plein */ } };
  st.notify = () => { for (const l of [...st.listeners]) l.fire(); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) { st.data = load(); st.notify(); } });
  window.addEventListener('pagehide', () => { for (const op of st.disconnect.splice(0)) op(); });
  let uid = null;
  try { uid = sessionStorage.getItem('fakefb-uid'); } catch { /* */ }
  if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('fakefb-uid', uid); } catch { /* */ } }
  st.uid = uid;
  return st;
})());

const split = (p) => String(p ?? '').split('/').filter(Boolean);
const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
function getAt(parts) {
  if (parts[0] === '.info') return parts[1] === 'connected' ? true : parts[1] === 'serverTimeOffset' ? 0 : null;
  let n = G.data;
  for (const p of parts) { if (n == null || typeof n !== 'object') return null; n = n[p]; }
  return n === undefined ? null : clone(n);
}
const resolve = (v) => {
  if (v && typeof v === 'object') {
    if (v['.sv'] === 'timestamp') return Date.now();
    const o = Array.isArray(v) ? [] : {};
    for (const [k, x] of Object.entries(v)) { const r = resolve(x); if (r !== null && r !== undefined) o[k] = r; }
    return Object.keys(o).length ? o : null;
  }
  return v;
};
function putAt(parts, value) {
  value = resolve(clone(value));
  if (!parts.length) { G.data = value ?? {}; return; }
  let n = G.data; const chain = [];
  for (const p of parts.slice(0, -1)) { if (n[p] == null || typeof n[p] !== 'object') n[p] = {}; chain.push([n, p]); n = n[p]; }
  const last = parts[parts.length - 1];
  if (value === null || value === undefined) delete n[last]; else n[last] = value;
  for (let i = chain.length - 1; i >= 0; i--) { const [o, k] = chain[i]; if (o[k] && typeof o[k] === 'object' && !Object.keys(o[k]).length) delete o[k]; }
}
const commit = () => { G.save(); G.notify(); };
// Relire l'état partagé juste avant chaque écriture : deux onglets qui écrivent presque en même temps ne s'écrasent pas.
const fresh = () => { G.data = G.load(); };

function snap(parts, val) {
  return { key: parts[parts.length - 1] ?? null, val: () => clone(val), exists: () => val !== null && val !== undefined,
    forEach(cb) { for (const [k, v] of Object.entries(val ?? {})) if (cb(snap([...parts, k], v)) === true) return true; return false; },
    child: (p) => snap([...parts, ...split(p)], getAt([...parts, ...split(p)])), get size() { return Object.keys(val ?? {}).length; } };
}

// ---------- app
export function initializeApp(config) { return { options: config, name: '[DEFAULT]' }; }
export function getApp() { return { name: '[DEFAULT]' }; }

// ---------- auth
export function getAuth() { return { get currentUser() { return G.user; } }; }
export function onAuthStateChanged(_auth, cb) { G.authCbs.add(cb); setTimeout(() => cb(G.user), 0); return () => G.authCbs.delete(cb); }
export async function signInAnonymously() {
  G.user = { uid: G.uid, isAnonymous: true, getIdToken: async () => 'fake' };
  for (const cb of G.authCbs) setTimeout(() => cb(G.user), 0);
  return { user: G.user };
}
export async function signOut() { G.user = null; for (const cb of G.authCbs) cb(null); }

// ---------- database
export function getDatabase() { return { fake: true }; }
export function ref(_db, path = '') { const parts = split(path); return { _parts: parts, key: parts[parts.length - 1] ?? null, toString: () => parts.join('/') }; }
export function child(r, path) { return ref(null, [...r._parts, ...split(path)].join('/')); }
export function serverTimestamp() { return { '.sv': 'timestamp' }; }
export function increment(n) { return { '.inc': n }; }
export async function get(r) { return snap(r._parts, getAt(r._parts)); }
export async function set(r, v) { fresh(); putAt(r._parts, v); commit(); }
export async function remove(r) { fresh(); putAt(r._parts, null); commit(); }
export async function update(r, values) {
  fresh();
  for (const [k, v] of Object.entries(values)) {
    const parts = [...r._parts, ...split(k)];
    if (v && typeof v === 'object' && '.inc' in v) putAt(parts, (getAt(parts) ?? 0) + v['.inc']); else putAt(parts, v);
  }
  commit();
}
export function push(r, value) {
  const key = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const c = ref(null, [...r._parts, key].join('/'));
  const p = value === undefined ? Promise.resolve(c) : set(c, value).then(() => c);
  return Object.assign(p, c, { then: p.then.bind(p) });
}
export async function runTransaction(r, fn) {
  fresh();
  const cur = getAt(r._parts); const next = fn(cur);
  if (next === undefined) return { committed: false, snapshot: snap(r._parts, cur) };
  putAt(r._parts, next); commit(); return { committed: true, snapshot: snap(r._parts, getAt(r._parts)) };
}
export function onValue(r, cb, _err) {
  let last;
  const l = { fire() { const v = getAt(r._parts); const s = JSON.stringify(v); if (s === last) return; last = s; cb(snap(r._parts, v)); } };
  G.listeners.add(l); setTimeout(() => l.fire(), 0);
  return () => G.listeners.delete(l);
}
export function off() {}
export function onDisconnect(r) {
  const ops = [];
  const add = (op) => { ops.push(op); G.disconnect.push(op); return Promise.resolve(); };
  return {
    remove: () => add(() => { putAt(r._parts, null); G.save(); }),
    set: (v) => add(() => { putAt(r._parts, v); G.save(); }),
    update: (vals) => add(() => { for (const [k, v] of Object.entries(vals)) putAt([...r._parts, ...split(k)], v); G.save(); }),
    cancel: () => { for (const op of ops) { const i = G.disconnect.indexOf(op); if (i >= 0) G.disconnect.splice(i, 1); } return Promise.resolve(); },
  };
}
export function goOnline() {} export function goOffline() {}
export function query(r) { return r; } export function orderByChild() {} export function equalTo() {} export function limitToLast() {}
export function connectDatabaseEmulator() {} export function connectAuthEmulator() {}
