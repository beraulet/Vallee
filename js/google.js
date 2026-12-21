// Connexion Google (Google Identity Services, jeton côté navigateur).
// Le jeton (valable ~1 h) est gardé localement pour ne pas redemander à chaque rechargement.
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPES } from './config.js?v=202612211633';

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

export const isConfigured = () => Boolean(GOOGLE_CLIENT_ID);
// Connecté = jeton valide ET toutes les autorisations de base accordées
export const isConnected = () => Boolean(token && token.expiresAt > Date.now() && GOOGLE_SCOPES.every((s) => token.scopes?.includes(s)));
export const wasConnected = () => Boolean(token);
export const hasScopes = (scopes) => isConnected() && scopes.every((s) => token.scopes?.includes(s));
export const onAuthChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

// À appeler depuis un clic (sinon le navigateur bloque la fenêtre Google).
export async function connect(extraScopes = []) {
  if (!isConfigured()) throw new Error('not-configured');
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

export function disconnect() { saveToken(null); }

export async function api(url, init = {}) {
  if (!isConnected()) throw new Error('not-connected');
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', ...(init.headers || {}), Authorization: `Bearer ${token.value}` },
  });
  if (res.status === 401) { saveToken({ ...token, expiresAt: 0 }); throw new Error('expired'); }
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

export const healthConnected = (scopes) =>
  Boolean(healthToken && healthToken.expiresAt > Date.now() && scopes.every((s) => healthToken.scopes?.includes(s)));
export const healthWasConnected = () => Boolean(healthToken);

export async function connectHealth(scopes) {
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
  if (!healthToken || healthToken.expiresAt <= Date.now()) throw new Error('health-expired');
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', ...(init.headers || {}), Authorization: `Bearer ${healthToken.value}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Google Health ${res.status}`); err.status = res.status; err.body = body;
    throw err;
  }
  return res.json();
}
