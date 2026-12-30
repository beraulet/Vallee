// Google Agenda : événements d'une période (tous les agendas affichés) + ajout rapide.
import { api } from './google.js?v=202612301151';

const BASE = 'https://www.googleapis.com/calendar/v3';

export function todayEvents(date = new Date()) {
  const start = new Date(date); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  return eventsBetween(start, end);
}

export async function eventsBetween(start, end) {
  const list = await api(`${BASE}/users/me/calendarList?minAccessRole=reader`);
  const cals = (list.items || []).filter((c) => c.selected !== false && !c.hidden);
  const results = await Promise.all(cals.map(async (c) => {
    const p = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    try {
      const r = await api(`${BASE}/calendars/${encodeURIComponent(c.id)}/events?${p}`);
      return (r.items || []).filter((e) => e.status !== 'cancelled').map((e) => ({
        id: e.id,
        title: e.summary || '(sans titre)',
        allDay: Boolean(e.start?.date),
        start: e.start?.dateTime ? new Date(e.start.dateTime) : null,
        end: e.end?.dateTime ? new Date(e.end.dateTime) : null,
        from: e.start?.date,      // journées entières : du jour « from » inclus au jour « to » exclu
        to: e.end?.date,
        color: c.backgroundColor,
        link: e.htmlLink,
      }));
    } catch { return []; }
  }));
  return results.flat().sort((a, b) => (a.allDay === b.allDay ? (a.start || 0) - (b.start || 0) : a.allDay ? -1 : 1));
}

// Ajout en langage naturel : « Dentiste demain 14h »
export async function quickAdd(text) {
  return api(`${BASE}/calendars/primary/events/quickAdd?text=${encodeURIComponent(text)}`, { method: 'POST' });
}
