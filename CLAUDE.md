# CLAUDE.md — Entre Nous

Projet perso : presse-papier partagé chiffré de bout en bout (PWA, applis Mac, Linux/Windows,
Android, relais Docker). `BRAINSTORM.md` fait référence pour les décisions de conception ;
`docs/developpement.md` pour les commandes, `docs/` pour la documentation publique.

- Le cœur (`web/src/core/`) ne dépend pas du DOM : il tourne dans le navigateur, la WKWebView
  du Mac et Node (tests). Garder cette propriété.
- Interface : Alpine.js **build CSP** (`@alpinejs/csp`) : pas d'`eval`, donc pas de fonctions
  fléchées ni de template literals dans les attributs HTML ; passer par des méthodes.
- Langues : français et anglais partout (interface, page d'accueil `web/public/` en anglais, `web/public/fr/` en français, docs `docs/en/`,
  `README.md` en anglais, `README.fr.md` en français). Tout texte d'interface passe par `web/src/i18n/fr.ts` + `en.ts` (`t('clé')`,
  `x-rich` pour le gras ; `x-html` est interdit en build CSP) ; jamais de variable de boucle `t`.
- Protocole relais : requêtes JSON `{ rid, op, … }`, réponses `{ rid, ok, … }`, évènements `{ ev, … }`.
  Ne jamais réutiliser `rid` comme champ métier.
- Dépôt public : aucune information d'infrastructure (hébergeur, serveur, chemins, hôtes SSH)
  dans les fichiers versionnés. Le déploiement du relais public est dans `CLAUDE.local.md` et
  `deploy/` (non versionnés).
- Tests : `cd web && npm test` (moteur) et `npm run test:ui` (interface, Chrome), avec le relais
  lancé et reconstruit (`docker compose up -d --build` à la racine).
- Le relais ne doit jamais journaliser de contenu ni d'identifiant de salle.
- Pas de version figée pour les images Docker de base (`node:lts-alpine`, `eclipse-temurin:21-jdk`).
- Interface : `native` = appli embarquée (Mac, Linux, Windows, Android), `desktop` = appli de
  bureau (pause, partage automatique, notifications), `mac` = ce qui est propre au Mac (icône
  de la barre des menus).
- Linux/Windows : `desktop/build.sh` (Docker), même pont que le Mac (`platform/desktop.ts`) ;
  non testées sur une vraie machine.
- CLI (`cli/`) : `entrenous`, même cœur, un seul fichier (`npm run build`) ; textes dans `cli/src/i18n.ts`
  (FR + EN), doc `docs/cli.md` + `docs/en/cli.md` ; tests `cd cli && npm test` (relais lancé).
- MCP (`entrenous mcp`, `cli/src/mcp.ts`) : ses outils sont les commandes du CLI, construits depuis
  `COMMANDS` ; jamais de liste d'outils à part. Une commande ajoutée est un outil ; son champ `mcp`
  dit seulement ce qui change par MCP.
- Nouveautés : toute évolution visible ajoute une entrée à `CHANGELOG.md` + `CHANGELOG.en.md` dans
  son commit, version = `node scripts/changelog.mjs next` ; une phrase courte et naturelle par ligne, qui dit
  ce que l'utilisateur y gagne, jamais comment la fonction marche ; `node scripts/changelog.mjs check`.
- Android : compiler avec `android/build.sh` (Docker), jamais d'outils installés sur le Mac.
  Ne jamais committer la clé de signature (`~/.config/entrenous/`).
