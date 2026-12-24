// Vallée – relais de connexion Google (Cloudflare Worker, gratuit).
// Il garde la connexion ouverte : il échange le code Google contre un « refresh token »,
// le renvoie chiffré à l'app, puis fournit de nouveaux jetons d'accès quand l'app en demande.
// Secrets à définir dans Cloudflare : GOOGLE_CLIENT_SECRET et SEAL_KEY (une longue phrase au hasard).

const CLIENT_ID = '720374652842-qal2belmlq8fnn9eth8rql76speli2v8.apps.googleusercontent.com';
const ALLOWED_ORIGIN = 'https://beraulet.github.io';

const SCOPES = {
  base: [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/tasks',
  ],
  // Google Health refuse les jetons qui contiennent d'autres autorisations
  health: [
    'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
    'https://www.googleapis.com/auth/googlehealth.sleep.readonly',
  ],
};
// Autorisations Google Health que l'app peut demander en plus (si accordées)
const HEALTH_OPTIONAL = ['https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly'];

const cors = (origin) => ({
  'Access-Control-Allow-Origin': origin === ALLOWED_ORIGIN ? origin : ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
});

const json = (data, status, origin) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });

/* ---------- Chiffrement du refresh token (AES-GCM) ---------- */
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function key(env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SEAL_KEY));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), new TextEncoder().encode(text));
  return `${b64(iv)}.${b64(ct)}`;
}
async function unseal(env, sealed) {
  const [iv, ct] = String(sealed).split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(env), unb64(ct));
  return new TextDecoder().decode(pt);
}

/* ---------- Google ---------- */
async function google(env, params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
  });
  return { status: res.status, data: await res.json() };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(origin) });
    if (req.method !== 'POST' || origin !== ALLOWED_ORIGIN) return json({ error: 'forbidden' }, 403, origin);

    const path = new URL(req.url).pathname;
    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400, origin); }

    // 1) Première connexion : code Google -> refresh token chiffré
    if (path === '/exchange') {
      const r = await google(env, { code: body.code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
      if (r.status !== 200 || !r.data.refresh_token) return json({ error: r.data.error || 'no_refresh_token' }, 400, origin);
      return json({ sealed: await seal(env, r.data.refresh_token), scope: r.data.scope }, 200, origin);
    }

    // 2) Nouveau jeton d'accès (base ou santé) à partir du refresh token
    if (path === '/token') {
      let scopes = SCOPES[body.kind];
      if (!scopes) return json({ error: 'bad_kind' }, 400, origin);
      if (body.kind === 'health' && Array.isArray(body.scopes)) {
        const extra = body.scopes.filter((x) => HEALTH_OPTIONAL.includes(x));
        scopes = [...scopes, ...extra];
      }
      let refresh;
      try { refresh = await unseal(env, body.sealed); } catch { return json({ error: 'invalid_grant' }, 401, origin); }
      const r = await google(env, { refresh_token: refresh, grant_type: 'refresh_token', scope: scopes.join(' ') });
      if (r.status !== 200) return json({ error: r.data.error || 'refresh_failed' }, r.data.error === 'invalid_grant' ? 401 : 400, origin);
      return json({ access_token: r.data.access_token, expires_in: r.data.expires_in, scope: r.data.scope }, 200, origin);
    }

    return json({ error: 'not_found' }, 404, origin);
  },
};
