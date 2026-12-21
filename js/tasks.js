// Google Tasks : liste par défaut, cocher, ajouter.
import { api } from './google.js?v=202612211804';

const BASE = 'https://tasks.googleapis.com/tasks/v1';

export async function openTasks() {
  const r = await api(`${BASE}/lists/@default/tasks?showCompleted=false&maxResults=100`);
  return (r.items || [])
    .filter((t) => t.title)
    .map((t) => ({ id: t.id, title: t.title, due: t.due ? new Date(t.due) : null, notes: t.notes }))
    .sort((a, b) => (a.due && b.due ? a.due - b.due : a.due ? -1 : b.due ? 1 : 0));
}

export const completeTask = (id) =>
  api(`${BASE}/lists/@default/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'completed' }),
  });

export const addTask = (title) =>
  api(`${BASE}/lists/@default/tasks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }),
  });
