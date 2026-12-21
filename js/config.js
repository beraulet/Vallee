// Réglages Google. Le Client ID n'est pas un secret : il peut être public.
// Il sera rempli après la création du projet Google Cloud (étape 1).
export const GOOGLE_CLIENT_ID = '';

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',      // fichiers créés par l'app seulement
  'https://www.googleapis.com/auth/calendar.events', // agenda (étape 2)
  'https://www.googleapis.com/auth/tasks',           // tâches (étape 2)
].join(' ');
