// Connexion Google (Google Identity Services, jeton côté navigateur).
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPES } from './config.js';

let token = null;
let client = null;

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
export const isConnected = () => Boolean(token && token.expiresAt > Date.now());

export async function connect() {
  if (!isConfigured()) throw new Error('not-configured');
  await loadGis();
  return new Promise((resolve, reject) => {
    client ||= google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: GOOGLE_SCOPES,
      callback: () => {},
    });
    client.callback = (resp) => {
      if (resp.error) return reject(resp);
      token = { value: resp.access_token, expiresAt: Date.now() + (resp.expires_in - 60) * 1000 };
      resolve(token);
    };
    client.requestAccessToken({ prompt: token ? '' : 'consent' });
  });
}

export async function api(url, init = {}) {
  if (!isConnected()) await connect();
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token.value}` },
  });
  if (!res.ok) throw new Error(`Google API ${res.status}`);
  return res.status === 204 ? null : res.json();
}
