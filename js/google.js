// Connexion Google (Google Identity Services, jeton côté navigateur).
// Le jeton (valable ~1 h) est gardé localement pour ne pas redemander à chaque rechargement.
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPES, HEALTH_SCOPES, HEART_SCOPES, TOKEN_BROKER_URL } from './config.js?v=202612241013';

const TOKEN_KEY = 'vallee:token';
let token = readToken();
let client = null;
const listeners = new Set();

function readToken() {
  try { return JSON.parse(localStorage.getItem(TOKEN_KEY)) || null; } catch { return null; }
}
function saveToken(t) {
  token = t;
  if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify(t)); else localStorage.removeItem(TOKEN_KEY);
  listeners.forEach((fn) => fn(isConnected()));
}

function loadGis() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true; s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}

/* ---------- Connexion durable via le relais ----------
   Une seule autorisation Google (avec la montre), un « refresh token » chiffré gardé ici,
   et le relais fournit des jetons frais sans fenêtre Google. */
const BROKER = TOKEN_BROKER_URL.replace(/\/$/, '');
const SEALED_KEY = 'vallee:sealed';
let sealed = (() => { try { return JSON.parse(localStorage.getItem(SEALED_KEY)) || null; } catch { return null; } })();
const fresh = { base: null, health: null };
const pending = {};

export const brokerMode = () => Boolean(BROKER);
export const hasHealthScope = (scope) => Boolean(BROKER ? sealed?.scopes?.includes(scope) : healthToken?.scopes?.includes(scope));

function saveSealed(v) {
  sealed = v;
  if (v) localStorage.setItem(SEALED_KEY, JSON.stringify(v)); else localStorage.removeItem(SEALED_KEY);
  fresh.base = fresh.health = null;
  listeners.forEach((fn) => fn(isConnected()));
}

async function brokerToken(kind) {
  const t = fresh[kind];
  if (t && t.expiresAt > Date.now()) return t.value;
  pending[kind] ||= (async () => {
    try {
      const res = await fetch(`${BROKER}/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sealed: sealed?.value, kind,
          // Jeton santé : toutes les autorisations Google Health accordées
          scopes: kind === 'health' ? (sealed?.scopes || []).filter((x) => x.includes('googlehealth')) : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) { saveSealed(null); throw new Error('expired'); }
      if (!res.ok) { const e = new Error(data.error || 'broker'); e.status = res.status; throw e; }
      fresh[kind] = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) - 60) * 1000 };
      return fresh[kind].value;
    } finally { delete pending[kind]; }
  })();
  return pending[kind];
}

async function brokerConnect() {
  await loadGis();
  const code = await new Promise((resolve, reject) => {
    const c = google.accounts.oauth2.initCodeClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: [...GOOGLE_SCOPES, ...HEALTH_SCOPES, ...HEART_SCOPES].join(' '),
      ux_mode: 'popup',
      // « consent » garantit que Google renvoie un refresh token
      prompt: 'consent',
      callback: (resp) => (resp.error ? reject(resp) : resolve(resp.code)),
      error_callback: reject,
    });
    c.requestCode();
  });
  const res = await fetch(`${BROKER}/exchange`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.sealed) throw new Error(data.error || 'exchange');
  saveSealed({ value: data.sealed, scopes: (data.scope || '').split(' ') });
}

export const isConfigured = () => Boolean(GOOGLE_CLIENT_ID);
// Connecté = jeton valide ET toutes les autorisations de base accordées
export const isConnected = () => (BROKER
  ? Boolean(sealed && GOOGLE_SCOPES.every((s) => sealed.scopes?.includes(s)))
  : Boolean(token && token.expiresAt > Date.now() && GOOGLE_SCOPES.every((s) => token.scopes?.includes(s))));
export const wasConnected = () => Boolean(BROKER ? sealed || token : token);
export const hasScopes = (scopes) => isConnected() && scopes.every((s) => token.scopes?.includes(s));
export const onAuthChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

// À appeler depuis un clic (sinon le navigateur bloque la fenêtre Google).
export async function connect(extraScopes = []) {
  if (!isConfigured()) throw new Error('not-configured');
  if (BROKER) return brokerConnect();
  await loadGis();
  const wanted = [...new Set([...GOOGLE_SCOPES, ...(token?.scopes || []), ...extraScopes])];
  return new Promise((resolve, reject) => {
    // Un client par demande : GIS exige les autorisations dès l'initialisation
    client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: wanted.join(' '),
      include_granted_scopes: true,
      prompt: '',
      callback: () => {},
    });
    client.callback = (resp) => {
      if (resp.error) return reject(resp);
      saveToken({
        value: resp.access_token,
        expiresAt: Date.now() + (Number(resp.expires_in) - 60) * 1000,
        scopes: (resp.scope || '').split(' '),
      });
      resolve(token);
    };
    client.error_callback = (err) => reject(err);
    client.requestAccessToken();
  });
}

export function disconnect() { saveToken(null); saveSealed(null); }

export async function api(url, init = {}) {
  if (!isConnected()) throw new Error('not-connected');
  const bearer = BROKER ? await brokerToken('base') : token.value;
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', ...(init.headers || {}), Authorization: `Bearer ${bearer}` },
  });
  if (res.status === 401) {
    if (BROKER) fresh.base = null; else saveToken({ ...token, expiresAt: 0 });
    throw new Error('expired');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Google API ${res.status}`); err.status = res.status; err.body = body;
    throw err;
  }
  if (res.status === 204) return null;
  const type = res.headers.get('content-type') || '';
  return type.includes('json') ? res.json() : res.text();
}

/* ---------- Jeton séparé pour Google Health ----------
   Google Health refuse les jetons qui contiennent d'autres autorisations (Drive, Agenda…),
   donc la montre a sa propre connexion, avec uniquement les autorisations santé. */
const HEALTH_KEY = 'vallee:healthToken';
let healthToken = (() => { try { return JSON.parse(localStorage.getItem(HEALTH_KEY)) || null; } catch { return null; } })();

export const healthConnected = (scopes) => (BROKER
  ? Boolean(sealed && scopes.every((s) => sealed.scopes?.includes(s)))
  : Boolean(healthToken && healthToken.expiresAt > Date.now() && scopes.every((s) => healthToken.scopes?.includes(s))));
export const healthWasConnected = () => Boolean(BROKER ? sealed : healthToken);

export async function connectHealth(scopes) {
  if (BROKER) return brokerConnect();
  await loadGis();
  return new Promise((resolve, reject) => {
    const c = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: scopes.join(' '),
      include_granted_scopes: false,
      prompt: '',
      callback: (resp) => {
        if (resp.error) return reject(resp);
        healthToken = {
          value: resp.access_token,
          expiresAt: Date.now() + (Number(resp.expires_in) - 60) * 1000,
          scopes: (resp.scope || '').split(' '),
        };
        localStorage.setItem(HEALTH_KEY, JSON.stringify(healthToken));
        resolve(healthToken);
      },
      error_callback: reject,
    });
    c.requestAccessToken();
  });
}

export async function healthApi(url, init = {}) {
  let bearer;
  if (BROKER) bearer = await brokerToken('health');
  else {
    if (!healthToken || healthToken.expiresAt <= Date.now()) throw new Error('health-expired');
    bearer = healthToken.value;
  }
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', ...(init.headers || {}), Authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Google Health ${res.status}`); err.status = res.status; err.body = body;
    throw err;
  }
  return res.json();
}
