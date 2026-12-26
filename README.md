# Vallée

Dashboard personnel cozy (PC et mobile) : habitudes, agenda, budget et cuisine, synchronisés via Google.
Web app installable (PWA) en HTML/CSS/JS, sans étape de build.

- `index.html` : point d'entrée
- `css/` : palette (`tokens.css`), base et grille bento
- `js/valley.js` : la vallée illustrée en fond
- `js/ambiance.js` : ambiance selon la nuit passée (`?ambiance=clair|doux|brume` pour tester)
- `js/config.js` : Client ID Google (public, pas un secret)
- `js/weekly.js` : récit de la semaine (calcul), `js/book.js` : le livre qui l'affiche (accueil le dimanche, puis Almanach)
