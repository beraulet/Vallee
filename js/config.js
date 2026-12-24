// Réglages Google. Le Client ID n'est pas un secret : il peut être public.
export const GOOGLE_CLIENT_ID = '720374652842-qal2belmlq8fnn9eth8rql76speli2v8.apps.googleusercontent.com';

// Relais de connexion durable (Cloudflare Worker, voir worker/token-broker.js).
// Vide = connexion classique qui expire au bout d'une heure.
export const TOKEN_BROKER_URL = 'https://vallee-auth.rauletberenger.workers.dev';

// Accès de base : Drive (fichiers créés par l'app seulement), agenda, tâches.
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/tasks',
];

// Accès montre (Google Health), demandé à part.
export const HEALTH_SCOPES = [
  'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
  'https://www.googleapis.com/auth/googlehealth.sleep.readonly',
];
// Fréquence cardiaque (facultatif : demandé à la connexion, l'app marche sans)
export const HEART_SCOPES = [
  'https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly',
];
