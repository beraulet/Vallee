// Sauvegarde du fichier vallee-data.json dans ton Google Drive.
import { api, isConnected } from './google.js?v=202612260843';
import { get, replace, subscribe } from './store.js?v=202612260843';

const NAME = 'vallee-data.json';
const FILE_KEY = 'vallee:driveFileId';
let fileId = localStorage.getItem(FILE_KEY);
let pushTimer = null;
let status = 'idle';
const listeners = new Set();

function setStatus(s) { status = s; listeners.forEach((fn) => fn(s)); }
export const onSyncStatus = (fn) => { listeners.add(fn); fn(status); return () => listeners.delete(fn); };

async function findFile() {
  if (fileId) return fileId;
  const q = encodeURIComponent(`name='${NAME}' and trashed=false`);
  const res = await api(`https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`);
  fileId = res.files?.[0]?.id || null;
  if (fileId) localStorage.setItem(FILE_KEY, fileId);
  return fileId;
}

async function createFile(data) {
  const boundary = 'vallee' + Math.random().toString(36).slice(2);
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: NAME, mimeType: 'application/json' }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
    JSON.stringify(data) + `\r\n--${boundary}--`;
  const res = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  });
  fileId = res.id;
  localStorage.setItem(FILE_KEY, fileId);
}

async function push() {
  if (!isConnected()) return;
  setStatus('saving');
  try {
    const data = get();
    if (!(await findFile())) await createFile(data);
    else {
      await api(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
    }
    setStatus('saved');
  } catch (e) {
    if (e.status === 404) { fileId = null; localStorage.removeItem(FILE_KEY); }
    console.warn('Drive push', e); setStatus('error');
  }
}

// Au démarrage / à la connexion : on garde la version la plus récente.
export async function pull() {
  if (!isConnected()) return;
  setStatus('syncing');
  try {
    if (!(await findFile())) { await push(); return; }
    const remote = await api(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
    const local = get();
    if ((remote?.updatedAt || 0) > (local.updatedAt || 0)) replace(remote);
    else if ((remote?.updatedAt || 0) < (local.updatedAt || 0)) await push();
    setStatus('saved');
  } catch (e) {
    if (e.status === 404) { fileId = null; localStorage.removeItem(FILE_KEY); return pull(); }
    console.warn('Drive pull', e); setStatus('error');
  }
}

export function startAutoSave() {
  subscribe((_, { replaced } = {}) => {
    if (replaced) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 1500);
  });
  // Re-synchro quand on revient sur l'app (ex. après l'avoir utilisée sur le téléphone)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
}
