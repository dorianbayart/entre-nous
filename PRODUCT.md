# Product

<!-- impeccable:product-schema 1 -->

<!-- Ce fichier décrit le produit pour les outils de conception (Impeccable) et les agents.
     Les décisions techniques sont dans BRAINSTORM.md ; l'identité visuelle dans DESIGN.md. -->

## Platform

web

## Users

Une personne qui a plusieurs appareils et veut passer un texte, une photo ou un fichier de l'un à
l'autre, tout de suite, sans compte ni câble. Quatre publics, tous visés par le site :

- **Appareils de marques différentes** : téléphone Android et Mac, iPhone et PC Windows, Linux…
  Les outils intégrés (AirDrop, presse-papier universel d'Apple, Lien avec Windows) ne marchent
  qu'à l'intérieur d'une même marque. Situation type : « je veux cette photo de mon téléphone sur
  mon ordi », « je veux coller sur mon téléphone le texte copié sur mon PC ».
- **Attentifs à leur vie privée** : refusent un service qui lit leurs données ou exige un compte.
- **Développeurs, scripts et agents d'IA** : envoyer un fichier depuis un terminal ou un serveur
  vers leur téléphone, récupérer une photo dans un script (commande `entrenous`).
- **Auto-hébergeurs** : veulent leur propre relais (Docker, deux commandes).

Les personnes avec qui on partage un élément (lien de partage) ou à qui on demande un fichier
(demande de fichiers) n'ont rien à installer : elles ouvrent une page web.

## Product Purpose

Entre Nous est un presse-papier partagé entre les appareils d'une même personne (ou d'un groupe :
famille, collègues), chiffré de bout en bout, éphémère, sans compte. Textes, photos, vidéos,
fichiers et dossiers arrivent sur les autres appareils en un instant.

Réussite : quelqu'un qui arrive sur le site comprend en quelques secondes ce que ça fait,
télécharge l'appli de son appareil (ou ouvre l'appli web) et associe un deuxième appareil.

## Positioning

- **Toutes les plateformes, un seul historique** : Mac, Android, iPhone, Windows, Linux, navigateur
  et terminal (CLI), là où les outils intégrés s'arrêtent à une marque.
- **Chiffré de bout en bout, sans compte** : les appareils s'associent par QR code ou par lien ;
  le serveur ne voit que des données illisibles et ne garde rien sur disque.
- **Éphémère** : tout s'efface après la durée choisie par le groupe.
- **Direct sur le Wi-Fi** : sur le même réseau, les données vont directement d'un appareil à
  l'autre, et une copie chiffrée part aussi sur le relais ; ailleurs, tout passe par le relais.
- **Libre (AGPL) et auto-hébergeable**.
- Le site peut nommer d'autres produits (AirDrop, KDE Connect, LocalSend, Pushbullet,
  PairDrop/Snapdrop…), dans la FAQ et sur des pages « alternative à … », de façon factuelle.

## Operating Context

- Le site public est servi par le relais lui-même (`relay/src/server.js`) : site en anglais à la racine
  (`/`) et en français sous `/fr/` ; un navigateur en français arrivant sur `/` va sur `/fr/`, sauf choix
  contraire mémorisé (cookie) ; Nouveautés (`/changelog/`, `/fr/nouveautes/`) générées depuis
  `CHANGELOG.md` ; comparatif, alternatives à AirDrop et à Pushbullet, ligne de commande,
  auto-hébergement, questions fréquentes et documentation (`docs/`) générés par `web/site.mjs` ;
  appli web sous `/app/`.
- Les téléchargements pointent vers la dernière release GitHub ; le relais fournit `/release.json`
  (version, tailles) et `/funding.json` (jauge des dons Liberapay).
- Le visiteur arrive surtout depuis un moteur de recherche, GitHub ou un lien partagé ; souvent sur
  son téléphone, puis passe sur son ordinateur (QR code de la page).
- Politique de sécurité stricte (CSP `script-src 'self'`, `style-src 'self'`) : pas de script ni de
  style en ligne, pas de ressource tierce (police, statistiques, CDN).

## Capabilities and Constraints

- Applis : Mac (barre des menus, Swift), Android (Capacitor), Linux et Windows (Tauri, bêta),
  iPhone/iPad (appli web sur l'écran d'accueil), navigateur, CLI `entrenous` (Homebrew ou npm via
  la release ; jamais publiée sur le registre npm).
- Fonctions : partage automatique du presse-papier (ordinateurs), menu Partager (Android), dossiers,
  aperçus (photo, PDF, Markdown, vidéo et audio pendant le téléchargement, Picture-in-Picture),
  note partagée en direct, recherche, épingles, accusés de réception, lien de partage,
  demande de fichiers, plusieurs groupes, mode « Réseau local uniquement ».
- Applis non signées (Mac non notariée, APK hors Play Store, Windows sans certificat) : le site
  explique la confirmation demandée à l'installation.
- Limites (25 Mo par groupe, 24 h, 10 éléments, une épingle) : celles de la version gratuite, sur le
  serveur public, jamais celles du produit ; toujours l'écrire. Sans limite de taille en « Réseau local
  uniquement » ; réglables sur son propre serveur ; durée, historique et épingles étendus avec
  Entre Nous + (bientôt disponible).
- Textes publics : décrire la configuration par défaut (« le serveur ne garde rien sur disque »).
- Aucune information d'infrastructure (hébergeur, serveur, chemins) dans le dépôt : il est public.
- Pas de traceur, pas de statistiques de visite.

## Brand Commitments

- Nom : **Entre Nous** (espace insécable dans les pages : `Entre&nbsp;Nous`).
- Accroche, mot pour mot, partout où elle apparaît à l'écran : « Le copier-coller, en mieux. »
  puis « Un presse-papier malin, partagé, multiplateforme, chiffré de bout en bout, éphémère, sans
  compte, sans trace. » (EN : « Copy-paste, only better. » / « A smart clipboard: shared,
  cross-platform, end-to-end encrypted, ephemeral, no account, no trace. »)
- `<title>`, meta description et description GitHub peuvent porter des mots-clés de recherche.
- Dans la liste des plateformes, « CLI » plutôt que « Terminal ».
- Voix : tutoiement, français simple et naturel (jamais traduit de l'anglais), phrases courtes qui
  disent ce que la personne fait et obtient ; mots courants (prévisualiser, télécharger,
  Picture-in-Picture) ; pas de jargon (« serveur » plutôt que « relais » pour le grand public,
  « associer » plutôt que « appairer »). Les textes de présentation donnent envie avec une scène
  concrète, jamais une liste plate de fonctions.
- Bilingue : chaque texte existe en français et en anglais.

## Evidence on Hand

- Captures et animations réelles de l'appli : `web/public/images/*.webp` (site),
  `docs/images/*` (README), générées par `web/scripts/screenshots.mjs`.
- Schémas : `docs/images/chiffrement*.svg`, `docs/images/reseau*.svg`.
- Fiches store : `fastlane/metadata/android/{fr-FR,en-US}` (titre, descriptions, captures).
- Code source public, licence AGPL-3.0-or-later ; documentation technique dans `docs/`.
- Aucun témoignage, chiffre d'utilisateurs, note de store ni article de presse : ne pas en inventer.

## Product Principles

1. **Rien à comprendre pour commencer** : un appareil, un QR code, et ça marche.
2. **Personne d'autre ne lit** : chiffrement de bout en bout, aucun compte, aucun traceur, aucun log.
3. **Partout pareil** : la même interface et le même historique sur chaque appareil.
4. **Rien ne traîne** : tout expire, rien n'est gardé sur disque par défaut.
5. **Vérifiable** : code ouvert, relais auto-hébergeable, limites connues écrites noir sur blanc.

## Accessibility & Inclusion

- Mode clair et sombre selon le système ; animations remplacées par une image fixe avec
  `prefers-reduced-motion`.
- Textes alternatifs descriptifs sur toutes les captures.
